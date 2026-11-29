/**
 * VAPID-Schlüsselpaar der Instanz (RFC 8292): Damit weist sich der Server
 * gegenüber den Push-Diensten aus; der öffentliche Schlüssel geht beim
 * Abonnieren an den Browser (`applicationServerKey`).
 *
 * Keine Pflicht-Variable: Das Paar entsteht beim ersten Bedarf und liegt als
 * InstanceSetting `push.vapid` in der Datenbank, der private Schlüssel
 * verschlüsselt (secret-box, Zweck `push.vapid`). Wer AUTH_SECRET ändert,
 * macht den privaten Schlüssel unlesbar — dann entsteht ein neues Paar und
 * alle Geräte müssen Push neu einschalten (die alten Abos lehnen die Dienste ab).
 */
import { generateVAPIDKeys } from "web-push";
import { z } from "zod";

import { openSecret, sealSecret, SecretBoxError } from "@/lib/crypto/secret-box";
import { publicBaseUrl } from "@/mcp/context";
import { getOperator } from "@/lib/settings/operator";
import { prisma, type Db } from "@/lib/prisma";

export const VAPID_SETTING_KEY = "push.vapid";
export const VAPID_PURPOSE = "push.vapid";
/** Kontakt, wenn weder Betreiber-E-Mail noch eine https-Adresse der Instanz bekannt ist. */
export const VAPID_FALLBACK_SUBJECT = "mailto:push@digitalbrain.invalid";

const stored = z.object({ publicKey: z.string().min(80).max(100), privateKeyEnc: z.string().min(10) });

export type VapidKeys = { publicKey: string; privateKey: string };

async function readKeys(db: Db): Promise<VapidKeys | null> {
  const row = await db.instanceSetting.findUnique({ where: { key: VAPID_SETTING_KEY } });
  const parsed = stored.safeParse(row?.value);
  if (!parsed.success) return null;
  try {
    return { publicKey: parsed.data.publicKey, privateKey: openSecret(parsed.data.privateKeyEnc, VAPID_PURPOSE) };
  } catch (err) {
    if (err instanceof SecretBoxError) return null;
    throw err;
  }
}

/**
 * Liefert das Schlüsselpaar; legt es beim ersten Aufruf an. Ist das
 * gespeicherte Paar unlesbar (AUTH_SECRET geändert), wird es ersetzt und alle
 * Abos werden gelöscht — sie gehören zum alten Schlüssel.
 */
export async function getVapidKeys(): Promise<VapidKeys> {
  const db = prisma;
  const existing = await readKeys(db);
  if (existing) return existing;
  const fresh = generateVAPIDKeys();
  const value = { publicKey: fresh.publicKey, privateKeyEnc: sealSecret(fresh.privateKey, VAPID_PURPOSE) };
  const row = await db.instanceSetting.findUnique({ where: { key: VAPID_SETTING_KEY } });
  if (row) {
    // Unlesbar oder kaputt: ersetzen. Abos des alten Schlüssels sind wertlos.
    await db.$transaction([
      db.instanceSetting.update({ where: { key: VAPID_SETTING_KEY }, data: { value } }),
      db.pushSubscription.deleteMany({}),
    ]);
    return fresh;
  }
  try {
    await db.instanceSetting.create({ data: { key: VAPID_SETTING_KEY, value } });
    return fresh;
  } catch {
    // Gleichzeitig angelegt (Server und Worker): das gespeicherte gewinnt.
    const again = await readKeys(db);
    if (again) return again;
    throw new Error("VAPID-Schlüssel ließen sich nicht anlegen.");
  }
}

/**
 * Kontakt für die Push-Dienste (`sub` im VAPID-JWT): Betreiber-E-Mail aus der
 * Verwaltung, sonst die öffentliche Adresse (nur https — die Dienste nehmen
 * nur https: oder mailto:), sonst ein neutraler Platzhalter.
 */
export async function vapidSubject(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const op = await getOperator();
  if (op.email) return `mailto:${op.email}`;
  const base = publicBaseUrl(env);
  if (base?.startsWith("https://") && !/^https:\/\/localhost(?::|\/|$)/.test(base)) return base;
  return VAPID_FALLBACK_SUBJECT;
}
