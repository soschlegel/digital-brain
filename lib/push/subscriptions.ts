/**
 * Push-Abos je Person und Gerät: speichern, auflisten, entfernen,
 * Testmitteilung — und die Zustellung an alle Geräte einer Person.
 *
 * Abos gehören immer der angemeldeten Person (Web-Sitzung, keine API-Keys).
 * Abgelaufene Abos (404/410 vom Push-Dienst) und solche mit unzulässiger
 * Adresse werden beim Senden gelöscht; beim Sperren eines Nutzers
 * verschwinden alle seine Abos (lib/users/service.ts).
 */
import { createHash, timingSafeEqual } from "node:crypto";

import { z } from "zod";

import type { Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { deviceLabel } from "@/lib/drops/device";
import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";

import { checkPushEndpoint, PUSH_ENDPOINT_MAX, testPushOrigins } from "./hosts";
import { sendPush, type PushResult } from "./send";
import { getVapidKeys, vapidSubject } from "./vapid";

/** Höchstens so viele Geräte je Person; das am längsten unbenutzte fällt weg. */
export const MAX_DEVICES = 20;

const b64url = (min: number, max: number) => z.string().min(min).max(max).regex(/^[A-Za-z0-9_-]+$/, "Ungültiger Schlüssel.");

export const subscriptionInput = z.object({
  endpoint: z.string().min(1).max(PUSH_ENDPOINT_MAX),
  keys: z.object({
    // 65 Byte (unkomprimierter P-256-Punkt) bzw. 16 Byte, base64url ohne „=“.
    p256dh: b64url(86, 88),
    auth: b64url(16, 44),
  }),
});
export type SubscriptionInput = z.input<typeof subscriptionInput>;

export type PushPayload = { title: string; body: string; url: string; tag: string };

function requireSession(actor: Actor): void {
  if (actor.kind !== "session") throw new AccessDeniedError();
}

/** Öffentlicher VAPID-Schlüssel für `pushManager.subscribe` (legt das Paar bei Bedarf an). */
export async function pushPublicKey(): Promise<string> {
  return (await getVapidKeys()).publicKey;
}

/**
 * Eine Meldung für jede abgelehnte Adresse: unbekannter Push-Dienst ebenso wie
 * eine Adresse, die schon einem anderen Konto gehört. Der Text darf den
 * zweiten Fall nicht nennen; er stimmt für beide.
 */
export const PUSH_REJECTED_MESSAGE =
  "Push ließ sich auf diesem Gerät nicht einschalten. Versuche es noch einmal. Klappt es dann auch nicht, wird der Push-Dienst dieses Browsers nicht unterstützt.";

/** Zeitkonstanter Vergleich; der Hash gleicht unterschiedliche Längen aus. */
function sameSecret(a: string, b: string): boolean {
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(a), digest(b));
}

type SubscriptionData = { endpoint: string; p256dh: string; auth: string; deviceLabel: string | null };

/**
 * Abo anlegen, das eigene auffrischen oder ein fremdes übernehmen. `null` =
 * die Adresse gehört einem anderen Konto und die Schlüssel passen nicht.
 * Jeder Schritt schreibt nur, wenn der gelesene Stand noch gilt; ändert ein
 * gleichzeitiger Aufruf ihn, beginnt der nächste Versuch von vorn.
 */
async function claimSubscription(userId: string, data: SubscriptionData): Promise<{ id: string } | null> {
  const { endpoint, p256dh, auth, deviceLabel } = data;
  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = await prisma.pushSubscription.findUnique({ where: { endpoint } });
    if (!existing) {
      try {
        return await prisma.pushSubscription.create({ data: { userId, ...data }, select: { id: true } });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
        throw err;
      }
    }
    // Beide Vergleiche immer ausführen, damit die Dauer nicht sagt, welcher Schlüssel falsch ist.
    const sameP256dh = sameSecret(existing.p256dh, p256dh);
    const sameAuth = sameSecret(existing.auth, auth);
    if (existing.userId !== userId && !(sameP256dh && sameAuth)) return null;
    const res = await prisma.pushSubscription.updateMany({
      where: { id: existing.id, userId: existing.userId, p256dh: existing.p256dh, auth: existing.auth },
      data: { userId, p256dh, auth, deviceLabel, lastError: null, lastErrorAt: null },
    });
    if (res.count > 0) return { id: existing.id };
  }
  return null;
}

/**
 * Speichert das Abo dieses Geräts. Gibt es dieselbe Adresse schon bei einem
 * anderen Konto (Kontowechsel im selben Browser), wechselt sie nur dann den
 * Besitzer, wenn auch beide Schlüssel stimmen: Sie entstehen mit dem Abo im
 * Browser und bleiben, solange es besteht. Die Adresse allein kennen auch
 * andere (Push-Dienst, Protokolle) — mit ihr ließe sich sonst ein fremdes
 * Gerät stumm schalten. Das eigene Abo darf neue Schlüssel bekommen: Es lässt
 * sich ohnehin entfernen und neu anlegen, ein Beweis brächte nichts.
 */
export async function savePushSubscription(actor: Actor, raw: SubscriptionInput, userAgent: string | null): Promise<{ id: string }> {
  requireSession(actor);
  const input = subscriptionInput.parse(raw);
  const endpoint = checkPushEndpoint(input.endpoint, { allowOrigins: testPushOrigins() });
  if (!endpoint) throw new ValidationError(PUSH_REJECTED_MESSAGE);
  const label = deviceLabel(userAgent);
  const sub = await claimSubscription(actor.userId, { endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, deviceLabel: label });
  if (!sub) throw new ValidationError(PUSH_REJECTED_MESSAGE);
  const all = await prisma.pushSubscription.findMany({ where: { userId: actor.userId }, orderBy: [{ lastSuccessAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }], select: { id: true } });
  const surplus = all.filter((s) => s.id !== sub.id).slice(MAX_DEVICES - 1);
  if (surplus.length) await prisma.pushSubscription.deleteMany({ where: { id: { in: surplus.map((s) => s.id) } } });
  await audit({ actor, action: "push.subscribe", entityType: "PushSubscription", entityId: sub.id, details: { device: label } });
  return { id: sub.id };
}

export type DeviceItem = { id: string; label: string; createdAt: Date; lastSuccessAt: Date | null; lastError: string | null; endpointHost: string };

export async function listMyDevices(actor: Actor): Promise<DeviceItem[]> {
  requireSession(actor);
  const rows = await prisma.pushSubscription.findMany({ where: { userId: actor.userId }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => ({
    id: r.id,
    label: r.deviceLabel ?? "Unbekanntes Gerät",
    createdAt: r.createdAt,
    lastSuccessAt: r.lastSuccessAt,
    lastError: r.lastError,
    endpointHost: new URL(r.endpoint).hostname,
  }));
}

/** Entfernt ein Gerät (nach Id oder nach Adresse — „Push auf diesem Gerät aus“). Fremde Abos gibt es für die Person nicht. */
export async function removeMyDevice(actor: Actor, ref: { id: string } | { endpoint: string }): Promise<void> {
  requireSession(actor);
  const where = "id" in ref ? { id: z.string().min(1).max(100).parse(ref.id), userId: actor.userId } : { endpoint: z.string().min(1).max(PUSH_ENDPOINT_MAX).parse(ref.endpoint), userId: actor.userId };
  const res = await prisma.pushSubscription.deleteMany({ where });
  if (res.count === 0 && "id" in ref) throw new NotFoundError("Gerät nicht gefunden.");
  if (res.count > 0) await audit({ actor, action: "push.unsubscribe", entityType: "PushSubscription", entityId: "id" in ref ? ref.id : "endpoint" });
}

/** Ergebnis eines Versands an ein Abo in der Datenbank festhalten; abgelaufene/unzulässige löschen. */
async function recordResult(subId: string, res: PushResult): Promise<void> {
  if (res.kind === "ok") {
    await prisma.pushSubscription.updateMany({ where: { id: subId }, data: { lastSuccessAt: new Date(), lastError: null, lastErrorAt: null } });
  } else if (res.kind === "gone" || res.kind === "blocked") {
    await prisma.pushSubscription.deleteMany({ where: { id: subId } });
  } else {
    await prisma.pushSubscription.updateMany({ where: { id: subId }, data: { lastErrorAt: new Date(), lastError: res.reason.slice(0, 200) } });
  }
}

/** Mitteilung an ALLE Geräte einer Person. `delivered` = angenommene Zustellungen. */
export async function deliverToUser(userId: string, payload: PushPayload): Promise<{ delivered: number; devices: number; transientFailure: boolean }> {
  const subs = await prisma.pushSubscription.findMany({ where: { userId } });
  if (subs.length === 0) return { delivered: 0, devices: 0, transientFailure: false };
  const [vapid, subject] = await Promise.all([getVapidKeys(), vapidSubject()]);
  const body = JSON.stringify(payload);
  let delivered = 0;
  let transientFailure = false;
  for (const s of subs) {
    const res = await sendPush(s, body, { vapid, subject, topic: topicOf(payload.tag) });
    await recordResult(s.id, res);
    if (res.kind === "ok") delivered++;
    else if (res.kind === "failed" && res.transient) transientFailure = true;
  }
  return { delivered, devices: subs.length, transientFailure };
}

/** Topic-Kopfzeile (höchstens 32 Zeichen base64url): gleiche Mitteilungen ersetzen sich beim Push-Dienst. */
function topicOf(tag: string): string {
  return tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || "db";
}

/** „Testmitteilung senden“ an ein eigenes Gerät. */
export async function sendTestNotification(actor: Actor, id: string, payload: PushPayload): Promise<{ ok: boolean; message: string }> {
  requireSession(actor);
  const sub = await prisma.pushSubscription.findFirst({ where: { id: z.string().min(1).max(100).parse(id), userId: actor.userId } });
  if (!sub) throw new NotFoundError("Gerät nicht gefunden.");
  const [vapid, subject] = await Promise.all([getVapidKeys(), vapidSubject()]);
  const res = await sendPush(sub, JSON.stringify(payload), { vapid, subject, urgency: "high" });
  await recordResult(sub.id, res);
  switch (res.kind) {
    case "ok":
      return { ok: true, message: "Gesendet — die Mitteilung sollte gleich auf dem Gerät erscheinen." };
    case "gone":
      return { ok: false, message: "Das Gerät ist nicht mehr angemeldet (Abo abgelaufen) und wurde entfernt. Schalte Push dort neu ein." };
    case "blocked":
      return { ok: false, message: `Nicht gesendet: ${res.reason} Das Gerät wurde entfernt.` };
    default:
      return { ok: false, message: `Nicht gesendet: ${res.reason}${res.transient ? " Später noch einmal versuchen." : ""}` };
  }
}
