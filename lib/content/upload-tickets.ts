/**
 * Upload-Tickets (MCP `request_file_upload`): eine einmalige, kurzlebige
 * Adresse `PUT /api/mcp/upload/<token>`, an die ein Client mit Shell
 * (Claude Code, Desktop mit Dateizugriff) eine lokale Datei direkt schickt —
 * die Bytes gehen nicht durch das Modell.
 *
 * - Token: 32 Zufallsbytes (base64url, 43 Zeichen). Gespeichert wird nur
 *   SHA-256 (Suchschlüssel, eindeutiger Index) — kein Klartext in Datenbank,
 *   Log oder AuditLog. Bei 256 Bit Zufall genügt ein schneller Hash.
 * - Ausstellen (`issueUploadTicket`): nur ein API-Key-Akteur; das Recht am
 *   Ziel wird SOFORT geprüft (EDITOR, Name frei bzw. Basisversion aktuell),
 *   damit das Modell Fehler vor dem Hochladen erfährt. 10 Minuten gültig.
 * - Einlösen (`redeemUploadTicket`): Das Token ist die einzige Berechtigung
 *   der Route (keine Sitzung, kein Bearer). Das Ticket wird ATOMAR als
 *   benutzt markiert (bedingtes UPDATE auf „unbenutzt und nicht
 *   abgelaufen“) — genau ein Aufruf gewinnt, auch bei gleichzeitigen
 *   Anfragen. Danach wird der Akteur aus dem Key des Tickets NEU aufgebaut
 *   (widerrufen, abgelaufen, gesperrt → Absage) und über `createFile`/
 *   `replaceFile` gespeichert: Rechte, Audit (Kanal API_KEY), Index wie immer.
 *   Ein eingelöstes Ticket ist verbraucht, auch wenn das Speichern scheitert.
 * - Abgelaufene Tickets entfernt der Aufräumlauf (`purgeUploadTickets`).
 */
import { createHash, randomBytes } from "node:crypto";

import { z } from "zod";

import type { Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { actorFromApiKeyId } from "@/lib/auth/api-keys";
import { AccessDeniedError, AppError, ValidationError } from "@/lib/errors";
import type { FileEntry } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { checkRate } from "@/lib/rate-limit";

import { checkNewFileTarget, checkReplaceTarget, createFile, replaceFile } from "./files";
import { FOLDER_MAX, NAME_MAX } from "./names";
import { maxUploadBytes, type BlobSource } from "./storage";

export const UPLOAD_TICKET_TTL_MS = 10 * 60_000;
const TOKEN_BYTES = 32;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function generateUploadToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

/** Hat der Text die Form eines Tokens? Alles andere ist ohne Datenbank „unbekannt“. */
export function isUploadToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_RE.test(value);
}

export function hashUploadToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Unbekannt, abgelaufen oder schon benutzt — bewusst EINE Absage ohne Grund
 * (404), damit die Route nichts über fremde Tickets verrät.
 */
export class UploadTicketUnavailableError extends AppError {
  constructor() {
    super("Diese Upload-Adresse ist unbekannt, abgelaufen oder schon benutzt. Bitte über den Assistenten eine neue anfordern.", 404);
  }
}

const id = z.string().min(1).max(100);

export const issueUploadTicketInput = z.union([
  z.object({
    kind: z.literal("new"),
    projectId: id,
    topicId: id.nullable().optional(),
    folder: z.string().max(FOLDER_MAX).optional(),
    name: z.string().min(1).max(NAME_MAX),
  }),
  z.object({
    kind: z.literal("version"),
    fileId: id,
    baseVersion: z.number().int().positive(),
    name: z.string().min(1).max(NAME_MAX).optional(),
  }),
]);

export type IssueUploadTicketInput = z.input<typeof issueUploadTicketInput>;

export type IssuedUploadTicket = {
  /** Klartext — nur hier, genau einmal, für die Adresse. */
  token: string;
  ticketId: string;
  expiresAt: Date;
  maxBytes: number;
  target:
    | { kind: "new"; projectId: string; topicId: string | null; folder: string; name: string }
    | { kind: "version"; fileId: string; baseVersion: number; name: string; projectId: string; topicId: string | null };
};

/** Pfad der Upload-Route zu einem Token (relativ zur öffentlichen Adresse). */
export function uploadTicketPath(token: string): string {
  return `/api/mcp/upload/${token}`;
}

/** Stellt ein Ticket aus. Nur API-Keys; prüft das Ziel sofort. */
export async function issueUploadTicket(actor: Actor, raw: IssueUploadTicketInput, now = new Date()): Promise<IssuedUploadTicket> {
  if (actor.kind !== "apiKey") throw new ValidationError("Upload-Adressen gibt es nur für API-Keys (MCP).");
  const input = issueUploadTicketInput.parse(raw);
  const rate = checkRate("uploadTicket", actor.apiKeyId);
  if (!rate.ok) throw new ValidationError(`Zu viele Upload-Adressen in kurzer Zeit. Bitte in ${rate.retryAfter} s erneut versuchen.`);

  const token = generateUploadToken();
  const expiresAt = new Date(now.getTime() + UPLOAD_TICKET_TTL_MS);
  const base = { tokenHash: hashUploadToken(token), apiKeyId: actor.apiKeyId, userId: actor.userId, expiresAt };

  if (input.kind === "new") {
    const t = await checkNewFileTarget(actor, input);
    const ticket = await prisma.$transaction(async (tx) => {
      const row = await tx.uploadTicket.create({ data: { ...base, projectId: t.projectId, topicId: t.topicId, folder: t.folder, name: t.name } });
      await audit(
        {
          actor,
          action: "file.upload_ticket",
          entityType: "UploadTicket",
          entityId: row.id,
          projectId: t.projectId,
          topicId: t.topicId,
          details: { kind: "new", name: t.name, folder: t.folder, expiresAt: expiresAt.toISOString() },
        },
        tx,
      );
      return row;
    });
    return { token, ticketId: ticket.id, expiresAt, maxBytes: maxUploadBytes(), target: { kind: "new", ...t } };
  }

  const { file, name } = await checkReplaceTarget(actor, input.fileId, { baseVersion: input.baseVersion, name: input.name });
  const ticket = await prisma.$transaction(async (tx) => {
    const row = await tx.uploadTicket.create({ data: { ...base, fileId: file.id, baseVersion: input.baseVersion, name } });
    await audit(
      {
        actor,
        action: "file.upload_ticket",
        entityType: "UploadTicket",
        entityId: row.id,
        projectId: file.projectId,
        topicId: file.topicId,
        details: { kind: "version", fileId: file.id, baseVersion: input.baseVersion, name, expiresAt: expiresAt.toISOString() },
      },
      tx,
    );
    return row;
  });
  return {
    token,
    ticketId: ticket.id,
    expiresAt,
    maxBytes: maxUploadBytes(),
    target: { kind: "version", fileId: file.id, baseVersion: input.baseVersion, name: name ?? file.name, projectId: file.projectId, topicId: file.topicId },
  };
}

/**
 * Löst ein Ticket ein und speichert den Inhalt. Wirft
 * `UploadTicketUnavailableError` (unbekannt/abgelaufen/benutzt — immer gleich),
 * `AccessDeniedError` (Key gilt nicht mehr) und die Fehler von
 * `createFile`/`replaceFile` (Recht verloren, Konflikt, zu groß).
 */
export async function redeemUploadTicket(
  token: string,
  content: BlobSource,
  opts: { mimeType?: string | null; now?: Date } = {},
): Promise<{ file: FileEntry; created: boolean; actor: Actor }> {
  if (!isUploadToken(token)) throw new UploadTicketUnavailableError();
  const now = opts.now ?? new Date();
  const tokenHash = hashUploadToken(token);
  // Atomar: Nur wer die Zeile von „unbenutzt“ auf „benutzt“ setzt, darf weiter.
  const claimed = await prisma.uploadTicket.updateMany({
    where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (claimed.count !== 1) throw new UploadTicketUnavailableError();
  const ticket = await prisma.uploadTicket.findUnique({ where: { tokenHash } });
  if (!ticket) throw new UploadTicketUnavailableError();

  const actor = await actorFromApiKeyId(ticket.apiKeyId, now);
  if (!actor || actor.userId !== ticket.userId) {
    throw new AccessDeniedError("Der API-Key dieser Upload-Adresse gilt nicht mehr (widerrufen, abgelaufen oder Nutzer gesperrt).");
  }
  const auditDetails = { via: "upload_ticket", ticketId: ticket.id };
  if (ticket.fileId) {
    const file = await replaceFile(actor, ticket.fileId, {
      content,
      name: ticket.name ?? undefined,
      mimeType: opts.mimeType,
      baseVersion: ticket.baseVersion ?? undefined,
      maxBytes: maxUploadBytes(),
      auditDetails,
    });
    return { file, created: false, actor };
  }
  if (!ticket.projectId || !ticket.name) throw new UploadTicketUnavailableError();
  const file = await createFile(actor, {
    projectId: ticket.projectId,
    topicId: ticket.topicId,
    folder: ticket.folder,
    name: ticket.name,
    mimeType: opts.mimeType,
    content,
    maxBytes: maxUploadBytes(),
    auditDetails,
  });
  return { file, created: true, actor };
}

/** Aufräumlauf: abgelaufene Tickets (benutzt oder nicht) entfernen. */
export async function purgeUploadTickets(now = new Date()): Promise<number> {
  const res = await prisma.uploadTicket.deleteMany({ where: { expiresAt: { lt: now } } });
  return res.count;
}
