/**
 * Transfer-Ablage — Dienste mit Akteur.
 *
 * Ein Eintrag (Drop) gehört genau einem Nutzer; nur er sieht, lädt,
 * verlängert, löscht oder übernimmt ihn. Fremde und abgelaufene Einträge
 * antworten wie nicht vorhandene (NotFoundError). Das ist Besitz, keine
 * Rollenfrage — Rollen kommen erst bei der Übernahme in ein Projekt/Topic
 * ins Spiel, und dort entscheiden die Inhaltsdienste über lib/access.
 *
 * Jede Änderung veröffentlicht ein Ereignis (`drop.created`,
 * `drop.updated`, `drop.deleted`, nur Kennungen) in derselben Transaktion,
 * sodass es erst mit dem COMMIT verschickt wird. Der Echtzeitkanal stellt
 * es nur den Verbindungen dieses Nutzers zu (lib/realtime/audience.ts).
 *
 * API-Keys (MCP) dürfen die Dienste nach ihrem eigenen Transfer-Recht nutzen
 * — unabhängig von den Projekt-Scopes, entschieden in lib/access
 * (`requireTransferAccess`): ablegen ab SEND, lesen nur mit READ_SEND,
 * verlängern/löschen/übernehmen nur über die Web-Sitzung.
 */
import { rm } from "node:fs/promises";
import { Readable } from "node:stream";

import type { Drop, DropKind } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { requireTransferAccess, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { createBookmark, DuplicateBookmarkError } from "@/lib/bookmarks/service";
import { singleUrlIn } from "@/lib/bookmarks/url";
import { createFile } from "@/lib/content/files";
import { guessMimeType } from "@/lib/content/mime";
import { normalizeFileName } from "@/lib/content/names";
import { createNote, NOTE_TITLE_MAX } from "@/lib/content/notes";
import { formatBytes, maxUploadBytes, stageBlob, UploadTooLargeError, type BlobSource } from "@/lib/content/storage";
import { AppError, NotFoundError, ValidationError } from "@/lib/errors";
import { enqueue } from "@/lib/jobs/queue";
import { prisma, type Db } from "@/lib/prisma";
import { publish } from "@/lib/realtime/events";

import { dropTtlMs, MAX_DROP_TEXT_CHARS, maxDropBytes, maxDropsPerUser, maxDropTotalBytes } from "./config";
import { newStorageKey, openDropFile, placeDropFile, removeDropFile } from "./storage";

declare module "@/lib/realtime/events" {
  interface RealtimeEvents {
    /** Neuer Transfer-Eintrag (nur an die Verbindungen von `userId`). */
    "drop.created": { userId: string; dropId: string };
    /** Eintrag geändert (z. B. verlängert). */
    "drop.updated": { userId: string; dropId: string };
    /** Einträge entfernt (gelöscht, übernommen oder abgelaufen). */
    "drop.deleted": { userId: string; dropIds: string[] };
  }
}

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Abgelaufene Transfer-Einträge löschen; plant sich selbst neu. */
    "drops.cleanup": Record<string, never>;
  }
}

export const CLEANUP_JOB = "drops.cleanup";
const CLEANUP_DEDUPE = "drops:cleanup";

/** Was Liste und Ereignis-Nachladen liefern (ohne Speicherschlüssel). */
export type DropSummary = {
  id: string;
  kind: DropKind;
  /** Nur TEXT. */
  text: string | null;
  /** Nur FILE. */
  fileName: string | null;
  mimeType: string | null;
  size: number | null;
  deviceLabel: string | null;
  createdAt: Date;
  expiresAt: Date;
};

export type DropUsage = { count: number; bytes: number; maxCount: number; maxBytes: number; maxFileBytes: number };

/** Kontingent erschöpft: 409 (zu viele Einträge) bzw. 413 (zu viele Bytes). */
export class DropQuotaError extends AppError {
  constructor(message: string, status: 409 | 413) {
    super(message, status);
  }
}

const dropId = z.string().min(1).max(100);

const summarySelect = {
  id: true,
  kind: true,
  text: true,
  fileName: true,
  mimeType: true,
  size: true,
  deviceLabel: true,
  createdAt: true,
  expiresAt: true,
} as const;

function toSummary(d: Pick<Drop, keyof typeof summarySelect>): DropSummary {
  return { ...d };
}

function cleanDeviceLabel(v: string | null | undefined): string | null {
  const s = (v ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80);
  return s || null;
}

/** Sperre je Nutzer: Kontingentprüfung und Anlegen ohne Wettlauf. */
async function lockUser(tx: Db, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`drops:${userId}`}))`;
}

async function usageOf(db: Db, userId: string, now = new Date()): Promise<{ count: number; bytes: number }> {
  const agg = await db.drop.aggregate({
    where: { userId, expiresAt: { gt: now } },
    _count: { _all: true },
    _sum: { size: true },
  });
  return { count: agg._count._all, bytes: agg._sum.size ?? 0 };
}

function assertCount(count: number) {
  const max = maxDropsPerUser();
  if (count >= max) throw new DropQuotaError(`Zu viele Einträge (höchstens ${max}). Bitte erst etwas löschen.`, 409);
}

function assertBytes(bytes: number, add: number) {
  const max = maxDropTotalBytes();
  if (bytes + add > max) throw new DropQuotaError(`Speicher für Transfer erschöpft (höchstens ${formatBytes(max)} insgesamt).`, 413);
}

/** Eigener, nicht abgelaufener Eintrag — sonst NotFoundError (keine Auskunft über fremde). */
async function requireOwnDrop(actor: Actor, id: string, db: Db = prisma): Promise<Drop> {
  const drop = await db.drop.findFirst({ where: { id: dropId.parse(id), userId: actor.userId, expiresAt: { gt: new Date() } } });
  if (!drop) throw new NotFoundError("Eintrag nicht gefunden.");
  return drop;
}

/** Aufräum-Job für `runAt` einplanen (höchstens einer offen; ein früherer Termin gewinnt). */
export async function scheduleDropCleanup(runAt: Date): Promise<void> {
  try {
    const res = await enqueue(CLEANUP_JOB, {}, { runAt, dedupeKey: CLEANUP_DEDUPE, maxAttempts: 10 });
    if (res.deduplicated) {
      await prisma.job.updateMany({ where: { id: res.id, status: "PENDING", runAt: { gt: runAt } }, data: { runAt } });
    }
  } catch (err) {
    // Kein Grund, das Anlegen scheitern zu lassen: abgelaufene Einträge sind
    // ohnehin unsichtbar, der nächste Eintrag plant erneut.
    console.error("[drops] Aufräumen nicht einplanbar:", err);
  }
}

// ── Lesen ────────────────────────────────────────────────────────────────

/** Alle eigenen, nicht abgelaufenen Einträge, neueste zuerst. */
export async function listDrops(actor: Actor): Promise<DropSummary[]> {
  requireTransferAccess(actor, "read");
  const rows = await prisma.drop.findMany({
    where: { userId: actor.userId, expiresAt: { gt: new Date() } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: summarySelect,
  });
  return rows.map(toSummary);
}

export async function getDrop(actor: Actor, id: string): Promise<DropSummary> {
  requireTransferAccess(actor, "read");
  return toSummary(await requireOwnDrop(actor, id));
}

export async function getDropUsage(actor: Actor): Promise<DropUsage> {
  requireTransferAccess(actor, "read");
  const u = await usageOf(prisma, actor.userId);
  return { ...u, maxCount: maxDropsPerUser(), maxBytes: maxDropTotalBytes(), maxFileBytes: maxDropBytes() };
}

/** Neuester eigener, nicht abgelaufener Eintrag (Kachel „Transfer“ der Übersicht) — oder null. */
export async function latestDrop(actor: Actor, now = new Date()): Promise<{ createdAt: Date; deviceLabel: string | null } | null> {
  requireTransferAccess(actor, "read");
  return prisma.drop.findFirst({
    where: { userId: actor.userId, expiresAt: { gt: now } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, deviceLabel: true },
  });
}

export type DropContentMeta = { id: string; kind: DropKind; name: string; mimeType: string; size: number };

function textFileName(d: Pick<Drop, "createdAt">): string {
  const iso = d.createdAt.toISOString();
  return `text-${iso.slice(0, 10)}-${iso.slice(11, 16).replace(":", "")}.txt`;
}

function contentMeta(d: Drop): DropContentMeta {
  if (d.kind === "TEXT") {
    return { id: d.id, kind: d.kind, name: textFileName(d), mimeType: "text/plain", size: Buffer.byteLength(d.text ?? "", "utf8") };
  }
  return { id: d.id, kind: d.kind, name: d.fileName ?? "datei", mimeType: d.mimeType ?? "application/octet-stream", size: d.size ?? 0 };
}

/** Inhalt als Stream (Download); Text kommt als UTF-8-Datei. */
export async function openDropContent(actor: Actor, id: string): Promise<{ meta: DropContentMeta; stream: Readable }> {
  requireTransferAccess(actor, "read");
  const d = await requireOwnDrop(actor, id);
  const meta = contentMeta(d);
  if (d.kind === "TEXT") return { meta, stream: Readable.from([Buffer.from(d.text ?? "", "utf8")]) };
  return { meta, stream: openDropFile(d.storageKey!) };
}

/** Inhalt als Buffer (z. B. MCP); `maxBytes` liest nur den Anfang. */
export async function readDropContent(
  actor: Actor,
  id: string,
  opts: { maxBytes?: number } = {},
): Promise<{ meta: DropContentMeta; content: Buffer; truncated: boolean }> {
  const { meta, stream } = await openDropContent(actor, id);
  const limit = opts.maxBytes ?? Number.POSITIVE_INFINITY;
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for await (const chunk of stream) {
      const b = chunk as Buffer;
      chunks.push(b);
      total += b.length;
      if (total >= limit) break;
    }
  } finally {
    stream.destroy();
  }
  const content = Buffer.concat(chunks, total);
  const truncated = content.length > limit;
  return { meta, content: truncated ? content.subarray(0, limit) : content, truncated: truncated || meta.size > limit };
}

// ── Anlegen ──────────────────────────────────────────────────────────────

export const createTextDropInput = z.object({
  text: z
    .string()
    .max(MAX_DROP_TEXT_CHARS, `Text ist zu lang (höchstens ${MAX_DROP_TEXT_CHARS.toLocaleString("de-DE")} Zeichen).`)
    .transform((s) => s.replace(/\r\n?/g, "\n"))
    .refine((s) => s.trim().length > 0, "Text fehlt."),
  /** Herkunftsgerät (Kurzform, siehe device.ts). */
  deviceLabel: z.string().max(200).nullish(),
});
export type CreateTextDropInput = z.input<typeof createTextDropInput>;

export async function createTextDrop(actor: Actor, raw: CreateTextDropInput): Promise<DropSummary> {
  requireTransferAccess(actor, "send");
  const input = createTextDropInput.parse(raw);
  const expiresAt = new Date(Date.now() + dropTtlMs());
  const drop = await prisma.$transaction(async (tx) => {
    await lockUser(tx, actor.userId);
    const usage = await usageOf(tx, actor.userId);
    assertCount(usage.count);
    const d = await tx.drop.create({
      data: { userId: actor.userId, kind: "TEXT", text: input.text, deviceLabel: cleanDeviceLabel(input.deviceLabel), expiresAt },
      select: summarySelect,
    });
    await audit({ actor, action: "drop.create", entityType: "Drop", entityId: d.id, details: { kind: "TEXT", chars: input.text.length } }, tx);
    await publish("drop.created", { userId: actor.userId, dropId: d.id }, tx);
    return d;
  });
  await scheduleDropCleanup(expiresAt);
  return toSummary(drop);
}

export type CreateFileDropInput = {
  /** Anzeigename (wird geprüft, nie Teil eines Pfads). */
  name: string;
  /** Vom Client gemeldeter Typ — nur Rückfall, maßgeblich ist die Endung. */
  mimeType?: string | null;
  content: BlobSource;
  deviceLabel?: string | null;
};

/**
 * Legt einen Datei-Eintrag an. Der Inhalt wird gestreamt; abgebrochen wird
 * beim Überschreiten von MAX_DROP_BYTES bzw. des restlichen Kontingents.
 */
export async function createFileDrop(actor: Actor, input: CreateFileDropInput): Promise<DropSummary> {
  requireTransferAccess(actor, "send");
  const name = normalizeFileName(input.name);
  const mimeType = guessMimeType(name, input.mimeType);
  // Vorab prüfen, damit ein volles Kontingent nicht erst nach dem Upload auffällt.
  const before = await usageOf(prisma, actor.userId);
  assertCount(before.count);
  assertBytes(before.bytes, 0);
  const fileLimit = maxDropBytes();
  const quotaLeft = maxDropTotalBytes() - before.bytes;
  let staged;
  try {
    staged = await stageBlob(input.content, Math.min(fileLimit, quotaLeft));
  } catch (err) {
    if (err instanceof UploadTooLargeError && quotaLeft < fileLimit) assertBytes(before.bytes, quotaLeft + 1);
    if (err instanceof UploadTooLargeError) throw new UploadTooLargeError(fileLimit);
    throw err;
  }
  const storageKey = newStorageKey();
  const expiresAt = new Date(Date.now() + dropTtlMs());
  try {
    await placeDropFile(staged.tempPath, storageKey);
  } catch (err) {
    await rm(staged.tempPath, { force: true });
    throw err;
  }
  let drop;
  try {
    drop = await prisma.$transaction(async (tx) => {
      await lockUser(tx, actor.userId);
      const usage = await usageOf(tx, actor.userId);
      assertCount(usage.count);
      assertBytes(usage.bytes, staged.size);
      const d = await tx.drop.create({
        data: {
          userId: actor.userId,
          kind: "FILE",
          fileName: name,
          mimeType,
          size: staged.size,
          storageKey,
          deviceLabel: cleanDeviceLabel(input.deviceLabel),
          expiresAt,
        },
        select: summarySelect,
      });
      await audit({ actor, action: "drop.create", entityType: "Drop", entityId: d.id, details: { kind: "FILE", name, size: staged.size } }, tx);
      await publish("drop.created", { userId: actor.userId, dropId: d.id }, tx);
      return d;
    });
  } catch (err) {
    await removeDropFile(storageKey);
    throw err;
  }
  await scheduleDropCleanup(expiresAt);
  return toSummary(drop);
}

// ── Ändern, Löschen ──────────────────────────────────────────────────────

/** Ablauf neu ab jetzt (volle Frist DROP_TTL_HOURS) — „behalten“. */
export async function extendDrop(actor: Actor, id: string): Promise<DropSummary> {
  requireTransferAccess(actor, "manage");
  const drop = await prisma.$transaction(async (tx) => {
    const d = await requireOwnDrop(actor, id, tx);
    const updated = await tx.drop.update({ where: { id: d.id }, data: { expiresAt: new Date(Date.now() + dropTtlMs()) }, select: summarySelect });
    await publish("drop.updated", { userId: actor.userId, dropId: d.id }, tx);
    return updated;
  });
  return toSummary(drop);
}

async function publishDeleted(userId: string, ids: string[], db: Db = prisma) {
  // NOTIFY ist auf ~8 KB begrenzt: in Häppchen.
  for (let i = 0; i < ids.length; i += 100) {
    await publish("drop.deleted", { userId, dropIds: ids.slice(i, i + 100) }, db);
  }
}

export async function deleteDrop(actor: Actor, id: string): Promise<void> {
  requireTransferAccess(actor, "manage");
  const drop = await prisma.$transaction(async (tx) => {
    const d = await requireOwnDrop(actor, id, tx);
    await tx.drop.delete({ where: { id: d.id } });
    await audit({ actor, action: "drop.delete", entityType: "Drop", entityId: d.id, details: { kind: d.kind } }, tx);
    await publishDeleted(actor.userId, [d.id], tx);
    return d;
  });
  await removeDropFile(drop.storageKey);
}

/** Löscht alle eigenen Einträge; liefert die Anzahl. */
export async function deleteAllDrops(actor: Actor): Promise<number> {
  requireTransferAccess(actor, "manage");
  const drops = await prisma.$transaction(async (tx) => {
    const all = await tx.drop.findMany({ where: { userId: actor.userId }, select: { id: true, storageKey: true } });
    if (all.length === 0) return all;
    await tx.drop.deleteMany({ where: { id: { in: all.map((d) => d.id) } } });
    await audit({ actor, action: "drop.delete_all", entityType: "Drop", entityId: actor.userId, details: { count: all.length } }, tx);
    await publishDeleted(actor.userId, all.map((d) => d.id), tx);
    return all;
  });
  for (const d of drops) await removeDropFile(d.storageKey);
  return drops.length;
}

// ── Übernehmen ───────────────────────────────────────────────────────────

export const importDropInput = z.object({
  projectId: z.string().min(1).max(100),
  /** null/fehlend = direkt am Projekt. */
  topicId: z.string().min(1).max(100).nullish(),
  /** Nur für Dateien: Ordnerpfad "a/b". */
  folder: z.string().max(500).optional(),
  /** Text als Notiz (Standard; eine reine Web-Adresse wird ein Link) oder als Datei; Dateien immer als Datei. */
  as: z.enum(["note", "file"]).optional(),
  /** Dateiname (Datei) — Standard: Originalname bzw. text-<datum>.txt. */
  name: z.string().max(200).optional(),
  /** Titel (Notiz, Link) — Standard: erste Zeile des Texts bzw. aus der Adresse gebildet. */
  title: z.string().max(NOTE_TITLE_MAX).optional(),
  /** Eintrag nach erfolgreicher Übernahme löschen. */
  deleteAfter: z.boolean().optional(),
});
export type ImportDropInput = z.input<typeof importDropInput>;

export type ImportDropResult = {
  kind: "note" | "link" | "file";
  id: string;
  projectId: string;
  topicId: string | null;
  deleted: boolean;
  /** Nur Link: Die Adresse war am Ziel schon gespeichert, `id` ist der vorhandene Link. */
  duplicate?: boolean;
};

/** Titel aus der ersten nicht leeren Zeile (Markdown-Überschrift ohne #). */
export function titleFromText(text: string, fallback: string): string {
  const line = text.split("\n").map((l) => l.replace(/^#+\s*/, "").trim()).find((l) => l.length > 0) ?? "";
  const t = line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line;
  return t || fallback;
}

/**
 * Übernimmt einen Eintrag in ein Projekt/Topic. Die Rechte (EDITOR am Ziel)
 * prüfen createFile, createNote bzw. createBookmark über lib/access; ohne
 * Recht bleibt der Eintrag unverändert. Besteht der Text nur aus einer
 * Web-Adresse, wird er ein Link statt einer Notiz — dieselbe Erkennung wie
 * im Schnelleingang (singleUrlIn).
 */
export async function importDrop(actor: Actor, id: string, raw: ImportDropInput): Promise<ImportDropResult> {
  requireTransferAccess(actor, "manage");
  const input = importDropInput.parse(raw);
  const drop = await requireOwnDrop(actor, id);
  const topicId = input.topicId ?? null;
  const url = drop.kind === "TEXT" ? singleUrlIn(drop.text ?? "") : null;
  let result: ImportDropResult;

  if (drop.kind === "FILE") {
    if (input.as === "note") throw new ValidationError("Dateien lassen sich nur als Datei übernehmen.");
    // Erst öffnen, wenn createFile die Rechte geprüft hat und liest (der Stream startet lazy).
    const stream = openDropFile(drop.storageKey!);
    try {
      const f = await createFile(actor, {
        projectId: input.projectId,
        topicId,
        folder: input.folder ?? "",
        name: input.name?.trim() || drop.fileName || "datei",
        mimeType: drop.mimeType,
        content: stream,
        // Der Eintrag hat sein eigenes Limit schon eingehalten.
        maxBytes: Math.max(maxUploadBytes(), drop.size ?? 0),
      });
      result = { kind: "file", id: f.id, projectId: f.projectId, topicId: f.topicId, deleted: false };
    } finally {
      stream.destroy();
    }
  } else if (input.as === "file") {
    const f = await createFile(actor, {
      projectId: input.projectId,
      topicId,
      folder: input.folder ?? "",
      name: input.name?.trim() || textFileName(drop),
      content: Buffer.from(drop.text ?? "", "utf8"),
    });
    result = { kind: "file", id: f.id, projectId: f.projectId, topicId: f.topicId, deleted: false };
  } else if (url) {
    try {
      const b = await createBookmark(actor, { projectId: input.projectId, topicId, url, title: input.title?.trim() ?? "" });
      result = { kind: "link", id: b.id, projectId: b.projectId, topicId: b.topicId, deleted: false, duplicate: false };
    } catch (err) {
      // Schon gespeichert: nichts doppelt anlegen, den vorhandenen Link nennen
      // (wie beim Teilen). Das Schreibrecht hat createBookmark da schon geprüft.
      if (!(err instanceof DuplicateBookmarkError)) throw err;
      result = { kind: "link", id: err.existing.id, projectId: input.projectId, topicId, deleted: false, duplicate: true };
    }
  } else {
    const fallback = `Aus Transfer ${drop.createdAt.toLocaleString("de-DE", { timeZone: "Europe/Berlin" })}`;
    const n = await createNote(actor, {
      projectId: input.projectId,
      topicId,
      title: input.title?.trim() || titleFromText(drop.text ?? "", fallback),
      content: drop.text ?? "",
    });
    result = { kind: "note", id: n.id, projectId: n.projectId, topicId: n.topicId, deleted: false };
  }

  await audit({
    actor,
    action: "drop.import",
    entityType: "Drop",
    entityId: drop.id,
    projectId: result.projectId,
    topicId: result.topicId,
    details: { as: result.kind, targetId: result.id },
  });
  if (input.deleteAfter) {
    // Übernommen ist übernommen — scheitert nur das Löschen (z. B. parallel
    // schon gelöscht), bleibt das Ergebnis gültig.
    result.deleted = await deleteDrop(actor, drop.id).then(
      () => true,
      () => false,
    );
  }
  return result;
}

// ── Aufräumen (Worker) ───────────────────────────────────────────────────

/** Löscht abgelaufene Einträge samt Dateien und meldet `drop.deleted` je Nutzer. */
export async function purgeExpiredDrops(now = new Date(), batchSize = 500): Promise<number> {
  let total = 0;
  for (;;) {
    const expired = await prisma.drop.findMany({
      where: { expiresAt: { lte: now } },
      select: { id: true, userId: true, storageKey: true },
      take: batchSize,
    });
    if (expired.length === 0) break;
    await prisma.$transaction(async (tx) => {
      await tx.drop.deleteMany({ where: { id: { in: expired.map((d) => d.id) } } });
      const byUser = new Map<string, string[]>();
      for (const d of expired) byUser.set(d.userId, [...(byUser.get(d.userId) ?? []), d.id]);
      for (const [userId, ids] of byUser) await publishDeleted(userId, ids, tx);
    });
    for (const d of expired) await removeDropFile(d.storageKey);
    total += expired.length;
    if (expired.length < batchSize) break;
  }
  return total;
}

/**
 * Ein Aufräumlauf (Job "drops.cleanup"): löst zuerst den eigenen dedupeKey,
 * damit die Neuplanung nicht im laufenden Job aufgeht, löscht Abgelaufenes
 * und plant den nächsten Lauf zum frühesten Ablauf.
 */
export async function runDropCleanup(opts: { jobId?: string; now?: Date } = {}): Promise<{ removed: number; nextRunAt: Date | null }> {
  if (opts.jobId) await prisma.job.update({ where: { id: opts.jobId }, data: { dedupeKey: null } }).catch(() => undefined);
  const removed = await purgeExpiredDrops(opts.now ?? new Date());
  const next = await prisma.drop.findFirst({ orderBy: { expiresAt: "asc" }, select: { expiresAt: true } });
  if (next) await scheduleDropCleanup(next.expiresAt);
  return { removed, nextRunAt: next?.expiresAt ?? null };
}
