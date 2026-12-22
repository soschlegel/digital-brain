/**
 * Öffentliche Teilen-Links — Dienste mit Akteur (anlegen, widerrufen,
 * auflisten) und die Hilfen für den Lebenszyklus (Verschieben, Privat
 * schalten, Sperren, Löschen, Aufräumen). Beschreibung und Bedrohungsmodell:
 * docs/komponenten/teilen-links.md.
 *
 * Rechte ausschließlich über lib/access (Regel 8): anlegen
 * `requirePublicShareCreator`, verwalten und Adresse wieder anzeigen
 * `manageablePublicShares` (dieselben Regeln wie
 * `filterManageablePublicShares`/`filterPublicSharesWithVisibleAddress`),
 * „ruht“ `stillEntitledPublicShareIds`.
 * Das Token entsteht hier. Gespeichert werden sein SHA-256 (für den Abruf)
 * und — seit dem 15.12.2026 — eine mit `sealSecret` verschlüsselte Kopie
 * (`tokenSealed`), damit der Ersteller die Adresse später wieder sieht.
 * Klartext nie in Datenbank, Log oder AuditLog, ebenso wenig das Passwort.
 * Beenden und Ablauf leeren `tokenSealed`. Den öffentlichen Abruf (ohne
 * Akteur) erledigt lib/shares/public.ts — er kennt nur den Hash.
 */
import type { Prisma, PublicShareEnd, PublicShareKind } from "@/lib/generated/prisma/client";
import { z } from "zod";

import {
  manageablePublicShares,
  publicShareAccess,
  requireProjectManager,
  requirePublicShareCreator,
  requirePublicShareManager,
  requireTopicManager,
  stillEntitledPublicShareIds,
  type Actor,
  type ContentTarget,
} from "@/lib/access";
import { audit } from "@/lib/audit";
import { openSecret, sealSecret, SecretBoxError } from "@/lib/crypto/secret-box";
import { NotFoundError, RateLimitError, ValidationError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";
import { checkRate } from "@/lib/rate-limit";

import { isPublicSharingEnabled, showPublicSharingOffHint } from "./settings";
import {
  generateShareToken,
  hashSharePassword,
  hashShareToken,
  SHARE_PASSWORD_MAX,
  SHARE_PASSWORD_MIN,
  SHARE_VALIDITY,
  shareExpiry,
} from "./token";

export type { PublicShareKind };

const id = z.string().min(1).max(100);

export const createShareInput = z.object({
  kind: z.enum(["NOTE", "BOOKMARK"]),
  targetId: id,
  validity: z.enum(SHARE_VALIDITY),
  /** Nur bei `validity: "date"`: JJJJ-MM-TT. */
  date: z.string().max(10).optional(),
  /** Leer = ohne Passwort. */
  password: z
    .string()
    .max(SHARE_PASSWORD_MAX, `Passwort ist zu lang (höchstens ${SHARE_PASSWORD_MAX} Zeichen).`)
    .optional()
    .transform((s) => (s ? s : undefined))
    .refine((s) => s === undefined || [...s].length >= SHARE_PASSWORD_MIN, `Passwort ist zu kurz (mindestens ${SHARE_PASSWORD_MIN} Zeichen).`),
});
export type CreateShareInput = z.input<typeof createShareInput>;

type Place = { projectId: string; topicId: string | null };

/** Zweck für `sealSecret`: Ein so verschlüsseltes Token lässt sich für keinen anderen Zweck öffnen. */
export const SHARE_TOKEN_PURPOSE = "share.token";

/** Felder, die jedes Ende (Widerruf, Verschieben, …) setzt — die Adresse wird dabei sofort vergessen. */
function endData(reason: PublicShareEnd) {
  return { revokedAt: new Date(), endReason: reason, tokenSealed: null };
}

/** Ort und Titel des Ziels; fehlt es → NotFoundError (Rechte prüft der Aufrufer danach). */
async function loadTarget(kind: PublicShareKind, targetId: string, db: Db = prisma): Promise<Place & { title: string; archivedAt: Date | null }> {
  const select = { projectId: true, topicId: true, title: true, archivedAt: true } as const;
  const row = kind === "NOTE" ? await db.note.findUnique({ where: { id: targetId }, select }) : await db.bookmark.findUnique({ where: { id: targetId }, select });
  if (!row) throw new NotFoundError();
  return row;
}

function targetWhere(kind: PublicShareKind, targetId: string): Prisma.PublicShareWhereInput {
  return kind === "NOTE" ? { kind, noteId: targetId } : { kind, bookmarkId: targetId };
}

/** Offen = nicht widerrufen und nicht abgelaufen (zum Zeitpunkt `now`). */
export function openShareWhere(now = new Date()): Prisma.PublicShareWhereInput {
  return { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] };
}

function auditBase(share: { id: string; projectId: string; topicId: string | null }) {
  return { entityType: "PublicShare", entityId: share.id, projectId: share.projectId, topicId: share.topicId };
}

export type CreatedShare = {
  id: string;
  /** Pfad `/s/<token>` (gespeichert nur als Hash und verschlüsselte Kopie). */
  path: string;
  expiresAt: Date | null;
  hasPassword: boolean;
};

/**
 * Legt einen öffentlichen Link an (Regel 8) und liefert den Pfad mit Token.
 * Später sieht ihn nur noch der Ersteller in seinen Listen
 * (`ShareListItem.address`).
 */
export async function createPublicShare(actor: Actor, raw: CreateShareInput): Promise<CreatedShare> {
  const input = createShareInput.parse(raw);
  const target = await loadTarget(input.kind, input.targetId);
  const place = { projectId: target.projectId, topicId: target.topicId };
  // Archivierter Eintrag (Regel 7b): kein neuer Link — bestehende laufen weiter wie im Archiv des Projekts.
  await requirePublicShareCreator(actor, { ...place, archivedAt: target.archivedAt }, { enabled: await isPublicSharingEnabled() });
  const limited = checkRate("shareCreate", actor.userId);
  if (!limited.ok) throw new RateLimitError(limited.retryAfter);
  const expiresAt = shareExpiry(input.validity, input.date);
  if (expiresAt === "invalid") throw new ValidationError("Bitte ein gültiges Datum in der Zukunft wählen (höchstens ein Jahr).");
  const passwordHash = input.password ? await hashSharePassword(input.password) : null;
  const token = generateShareToken();
  const share = await prisma.$transaction(async (tx) => {
    const created = await tx.publicShare.create({
      data: {
        kind: input.kind,
        noteId: input.kind === "NOTE" ? input.targetId : null,
        bookmarkId: input.kind === "BOOKMARK" ? input.targetId : null,
        projectId: place.projectId,
        topicId: place.topicId,
        tokenHash: hashShareToken(token),
        tokenSealed: sealSecret(token, SHARE_TOKEN_PURPOSE),
        passwordHash,
        expiresAt,
        createdById: actor.userId,
      },
    });
    // Ohne Token und Passwort — nur, DASS eines gesetzt ist.
    await audit(
      {
        actor,
        action: "share.create",
        ...auditBase(created),
        details: { kind: input.kind, targetId: input.targetId, expiresAt: expiresAt?.toISOString() ?? null, password: passwordHash !== null },
      },
      tx,
    );
    return created;
  });
  return { id: share.id, path: `/s/${token}`, expiresAt, hasPassword: passwordHash !== null };
}

/** Widerruft einen Link sofort (Ersteller oder Verwalter des Orts). Schon erloschene bleiben, wie sie sind. */
export async function revokePublicShare(actor: Actor, shareId: string): Promise<void> {
  const share = await prisma.publicShare.findUnique({ where: { id: id.parse(shareId) } });
  if (!share) throw new NotFoundError("Link nicht gefunden.");
  await requirePublicShareManager(actor, share);
  if (share.revokedAt) return;
  await prisma.$transaction(async (tx) => {
    const res = await tx.publicShare.updateMany({ where: { id: share.id, revokedAt: null }, data: endData("REVOKED") });
    if (res.count > 0) await audit({ actor, action: "share.revoke", ...auditBase(share), details: { kind: share.kind } }, tx);
  });
}

// ── Listen ─────────────────────────────────────────────────────────────────

const LIST_SELECT = {
  id: true,
  kind: true,
  noteId: true,
  bookmarkId: true,
  projectId: true,
  topicId: true,
  passwordHash: true,
  tokenSealed: true,
  expiresAt: true,
  createdAt: true,
  createdById: true,
  lastAccessAt: true,
  accessCount: true,
  createdBy: { select: { name: true, email: true } },
  note: { select: { title: true } },
  bookmark: { select: { title: true } },
  project: { select: { name: true, slug: true } },
  topic: { select: { name: true, slug: true } },
} as const satisfies Prisma.PublicShareSelect;

type ListRow = Prisma.PublicShareGetPayload<{ select: typeof LIST_SELECT }>;

/**
 * Adresse eines Links in Listen — nur für den Ersteller (Regel 8,
 * `canSeePublicShareAddress`); für alle anderen fehlt das Feld ganz.
 * `unknown`: nie gespeichert (vor dem 15.12.2026 angelegt) oder schon
 * vergessen; `unreadable`: nicht zu entschlüsseln (z. B. AUTH_SECRET
 * geändert). Der Link selbst gilt in beiden Fällen weiter.
 */
export type ShareAddress = { state: "available"; path: string } | { state: "unknown" } | { state: "unreadable" };

/** Ein offener Link für Listen — ohne Hashes. */
export type ShareListItem = {
  id: string;
  kind: PublicShareKind;
  targetId: string;
  title: string;
  projectId: string;
  topicId: string | null;
  project: { name: string; slug: string };
  topic: { name: string; slug: string } | null;
  hasPassword: boolean;
  expiresAt: Date | null;
  createdAt: Date;
  createdBy: string;
  mine: boolean;
  lastAccessAt: Date | null;
  accessCount: number;
  /** Ruht, weil der Ersteller ihn heute nicht mehr anlegen dürfte (Regel 8) — Abruf liefert 404. */
  dormant: boolean;
  /** Nur beim Ersteller gesetzt. */
  address?: ShareAddress;
};

/** Adresse aus der verschlüsselten Spalte. Abgelaufene nie — die Spalte kann bis zum täglichen Aufräumen noch gefüllt sein. */
function addressOf(r: Pick<ListRow, "tokenSealed" | "expiresAt">, now: Date): ShareAddress {
  if (!r.tokenSealed || (r.expiresAt && r.expiresAt <= now)) return { state: "unknown" };
  try {
    return { state: "available", path: `/s/${openSecret(r.tokenSealed, SHARE_TOKEN_PURPOSE)}` };
  } catch (err) {
    if (err instanceof SecretBoxError) return { state: "unreadable" };
    throw err;
  }
}

/**
 * Listeneinträge der Links, die der Akteur verwalten darf. Verwalten und
 * Adresse entscheidet lib/access mit einem Kontext je Projekt
 * (`manageablePublicShares`), „ruht“ eine Sammelprüfung je (Ersteller,
 * Projekt) — nicht mehr je Zeile. `entitled` reicht der Aufrufer herein,
 * wenn er die Sammelprüfung schon über eine Obermenge gemacht hat.
 */
async function toManageableItems(actor: Actor, rows: ListRow[], entitled?: Set<string>): Promise<ShareListItem[]> {
  // Wer die Adresse sieht, entscheidet lib/access — nicht erst die Oberfläche.
  const { manageable, addressIds } = await manageablePublicShares(actor, rows);
  const stillEntitled = entitled ?? (await stillEntitledPublicShareIds(manageable));
  const now = new Date();
  const out: ShareListItem[] = [];
  for (const r of manageable) {
    out.push({
      id: r.id,
      kind: r.kind,
      targetId: (r.kind === "NOTE" ? r.noteId : r.bookmarkId) ?? "",
      title: (r.kind === "NOTE" ? r.note?.title : r.bookmark?.title) ?? "",
      projectId: r.projectId,
      topicId: r.topicId,
      project: r.project,
      topic: r.topic,
      hasPassword: r.passwordHash !== null,
      expiresAt: r.expiresAt,
      createdAt: r.createdAt,
      createdBy: r.createdBy.name ?? r.createdBy.email,
      mine: r.createdById === actor.userId,
      lastAccessAt: r.lastAccessAt,
      accessCount: r.accessCount,
      dormant: !stillEntitled.has(r.id),
      ...(addressIds.has(r.id) ? { address: addressOf(r, now) } : {}),
    });
  }
  return out;
}

/** Eigene offene Links (Freigaben, `/freigaben`), nur an Orten, die man noch lesen darf. */
export async function listMyPublicShares(actor: Actor): Promise<ShareListItem[]> {
  if (actor.kind !== "session") return [];
  const rows = await prisma.publicShare.findMany({
    where: { createdById: actor.userId, ...openShareWhere() },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: LIST_SELECT,
  });
  return toManageableItems(actor, rows);
}

/**
 * Offene Links eines Orts (Projekt direkt bzw. Topic) für seine Verwalter
 * (Mitglieder-Seite). Ansehen geht auch im Archiv.
 */
export async function listPlacePublicShares(actor: Actor, place: ContentTarget): Promise<ShareListItem[]> {
  const topicId = place.topicId ?? null;
  if (topicId) await requireTopicManager(actor, topicId, "view");
  else await requireProjectManager(actor, place.projectId, "view");
  const rows = await prisma.publicShare.findMany({
    where: { projectId: place.projectId, topicId, ...openShareWhere() },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: LIST_SELECT,
  });
  return toManageableItems(actor, rows);
}

/** Etikett „Öffentlich geteilt“ am Inhalt: für jeden, der ihn lesen darf. */
export type ShareBadge = {
  /** Offene, wirksame Links (ruhende zählen nicht). */
  count: number;
  /** Spätester Ablauf; null = mindestens einer ohne Ablauf. */
  until: Date | null;
  /** Darf hier neue Links anlegen. */
  canShare: boolean;
  /** Links, die der Akteur verwalten darf (mit Widerrufen). */
  manageable: ShareListItem[];
};

/**
 * Stand der öffentlichen Links eines Inhalts für die Detailseite. `null`,
 * wenn die Funktion ausgeschaltet ist (dann ist sie unsichtbar). Leserecht
 * am Ort prüft `publicShareAccess` (unsichtbar → 404).
 */
export async function publicShareBadge(actor: Actor, kind: PublicShareKind, targetId: string): Promise<ShareBadge | null> {
  if (!(await isPublicSharingEnabled())) return null;
  const target = await loadTarget(kind, id.parse(targetId));
  const place = { projectId: target.projectId, topicId: target.topicId };
  const access = await publicShareAccess(actor, place, { enabled: true });
  const rows = await prisma.publicShare.findMany({
    where: { ...targetWhere(kind, targetId), ...openShareWhere(), projectId: place.projectId, topicId: place.topicId },
    orderBy: { createdAt: "desc" },
    select: LIST_SELECT,
  });
  const entitled = await stillEntitledPublicShareIds(rows);
  const effective = rows.filter((r) => entitled.has(r.id));
  let until: Date | null = effective.length ? new Date(0) : null;
  for (const r of effective) {
    if (r.expiresAt === null) {
      until = null;
      break;
    }
    if (until && r.expiresAt > until) until = r.expiresAt;
  }
  return {
    count: effective.length,
    until,
    // Archivierter Eintrag: keine neuen Links (Regel 7b), bestehende bleiben sichtbar und widerrufbar.
    canShare: access.canShare && target.archivedAt === null,
    manageable: await toManageableItems(actor, rows, entitled),
  };
}

/** Zahl der offenen Links eines Inhalts (Rückfrage beim Verschieben). Leserecht prüft der Aufrufer. */
export async function countOpenPublicShares(kind: PublicShareKind, targetId: string): Promise<number> {
  return prisma.publicShare.count({ where: { ...targetWhere(kind, targetId), ...openShareWhere() } });
}

/**
 * Alles zu öffentlichen Links für den Kopf einer Detailseite (Notiz, Link):
 * Abzeichen, Zahl offener Links für die Rückfrage beim Verschieben (nur mit
 * Bearbeitungsrecht) und den Hinweis „ausgeschaltet“. Die beiden letzten
 * hängen nur am Abzeichen und laufen gleichzeitig.
 */
export async function publicShareHeader(
  actor: Actor,
  kind: PublicShareKind,
  targetId: string,
  canEdit: boolean,
): Promise<{ badge: ShareBadge | null; openShares: number; offHint: boolean }> {
  const badge = await publicShareBadge(actor, kind, targetId);
  const [openShares, offHint] = await Promise.all([
    canEdit && badge ? countOpenPublicShares(kind, targetId) : 0,
    !badge && canEdit ? showPublicSharingOffHint(actor) : false,
  ]);
  return { badge, openShares, offHint };
}

// ── Lebenszyklus (in der Transaktion des auslösenden Dienstes) ─────────────

/**
 * Beendet alle offenen Links, die `where` trifft, mit Grund und je einem
 * Audit-Eintrag. Die Rechte hat der aufrufende Dienst schon geprüft.
 */
async function endShares(tx: Db, where: Prisma.PublicShareWhereInput, reason: PublicShareEnd, actor: Actor | null): Promise<number> {
  const open = await tx.publicShare.findMany({ where: { ...where, revokedAt: null }, select: { id: true, kind: true, projectId: true, topicId: true } });
  if (open.length === 0) return 0;
  await tx.publicShare.updateMany({ where: { id: { in: open.map((s) => s.id) }, revokedAt: null }, data: endData(reason) });
  for (const s of open) await audit({ actor, action: "share.end", ...auditBase(s), details: { kind: s.kind, reason } }, tx);
  return open.length;
}

/**
 * Verschieben (auch innerhalb des Projekts): Der Link erlischt — am neuen
 * Ort liest eine andere Leserschaft mit; neu teilen ist eine bewusste
 * Entscheidung.
 */
export function endPublicSharesOnMove(tx: Db, kind: PublicShareKind, targetId: string, actor: Actor): Promise<number> {
  return endShares(tx, targetWhere(kind, targetId), "MOVED", actor);
}

/**
 * Projekt privat geschaltet: Links, die nicht vom Eigentümer stammen,
 * erlöschen endgültig (nicht nur ruhend) — sonst würden sie beim Wieder-Öffnen
 * des Projekts unbemerkt wieder gültig.
 */
export function endPublicSharesOnPrivacy(tx: Db, projectId: string, ownerId: string, actor: Actor): Promise<number> {
  return endShares(tx, { projectId, createdById: { not: ownerId } }, "PROJECT_PRIVATE", actor);
}

/** Ersteller gesperrt: alle seine Links erlöschen (Entsperren bringt sie nicht zurück). */
export function endPublicSharesOfBlockedUser(tx: Db, userId: string, actor: Actor): Promise<number> {
  return endShares(tx, { createdById: userId }, "CREATOR_BLOCKED", actor);
}

/**
 * Inhalt wird gelöscht: Die Zeilen verschwinden per Kaskade; vorher je ein
 * Audit-Eintrag „erloschen“, damit nachvollziehbar bleibt, was öffentlich war.
 */
export async function auditPublicSharesOnDelete(tx: Db, kind: PublicShareKind, targetId: string, actor: Actor): Promise<void> {
  const open = await tx.publicShare.findMany({ where: { ...targetWhere(kind, targetId), ...openShareWhere() }, select: { id: true, kind: true, projectId: true, topicId: true } });
  for (const s of open) await audit({ actor, action: "share.end", ...auditBase(s), details: { kind: s.kind, reason: "DELETED" } }, tx);
}

/** Erloschene und abgelaufene Einträge bleiben so lange zur Nachverfolgung, dann räumt `maintenance.cleanup` sie weg. */
export const SHARE_PURGE_AFTER_MS = 30 * 24 * 60 * 60_000;

/**
 * Täglich (`maintenance.cleanup`): Abgelaufene Links vergessen ihre Adresse,
 * auch wenn die Zeile noch 30 Tage bleibt. Erfasst vorsorglich auch beendete
 * Zeilen, die noch eine Adresse tragen (jedes Ende setzt sonst `endData`).
 */
export async function forgetEndedShareAddresses(now = new Date()): Promise<number> {
  const res = await prisma.publicShare.updateMany({
    where: { tokenSealed: { not: null }, OR: [{ revokedAt: { not: null } }, { expiresAt: { lte: now } }] },
    data: { tokenSealed: null },
  });
  return res.count;
}

export async function purgeEndedPublicShares(now = new Date(), keepMs = SHARE_PURGE_AFTER_MS): Promise<number> {
  const before = new Date(now.getTime() - keepMs);
  const res = await prisma.publicShare.deleteMany({ where: { OR: [{ revokedAt: { lt: before } }, { expiresAt: { lt: before } }] } });
  return res.count;
}
