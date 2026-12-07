/**
 * „Übernehmen“: eine Mail wird zu einer Notiz am gewählten Ort (Kopf mit
 * Von/An/Datum, darunter der Text), jeder gewählte Anhang zu einer Datei am
 * selben Ort (Ordner „E-Mail-Anhänge“), in der Notiz verlinkt. Angelegt wird
 * ausschließlich über die Dienste der Inhalte (`createFile`, `createNote`) —
 * Rechte (EDITOR am Ziel), Größenlimit, MIME-Bestimmung, AuditLog, Index,
 * Termin-Erkennung und KI-Kurzfassung laufen dadurch wie bei jeder Notiz.
 *
 * Doppelte Übernahme (gleiche Message-ID im gleichen Postfach) wird erkannt:
 * Ohne `again` kommt der Hinweis auf die vorhandene Notiz zurück, mit
 * `again` entsteht ausdrücklich eine weitere.
 */
import { z } from "zod";

import { requireContentRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { createFile, deleteFile } from "@/lib/content/files";
import { createNote } from "@/lib/content/notes";
import { maxUploadBytes } from "@/lib/content/storage";
import { ConflictError, ValidationError } from "@/lib/errors";
import { parseTargetValue } from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";
import { numberedName } from "@/lib/share/service";

import { requireMailInbox, type MailDeps } from "./account";
import { getInboxMessageWithContent, importsFor, type ImportedInfo } from "./inbox";
import { MAIL_REF_MAX } from "./folders";
import { MAIL_ATTACHMENTS_MAX } from "./parse";
import { buildMailNoteMarkdown, defaultNoteTitle, formatBytes, MAIL_ATTACHMENT_FOLDER } from "./text";

export const mailImportInput = z.object({
  // Kennung = <Postfach-Id>.<Ordner als base64url>.<UIDVALIDITY>-<UID> (lib/mail/folders.ts):
  // mit langen Ordner-/Labelnamen weit über 40 Zeichen — Obergrenze wie parseMailRef.
  ref: z.string().trim().min(1).max(MAIL_REF_MAX, "Die Kennung der E-Mail ist ungültig. Bitte den Posteingang neu laden."),
  target: z.string().trim().min(1, "Bitte ein Ziel wählen.").max(210),
  title: z.string().trim().max(200, "Titel ist zu lang (höchstens 200 Zeichen).").default(""),
  attachments: z
    .array(z.coerce.number().int().min(0).max(MAIL_ATTACHMENTS_MAX - 1))
    .max(MAIL_ATTACHMENTS_MAX)
    .default([]),
  again: z.boolean().default(false),
});
export type MailImportInput = z.input<typeof mailImportInput>;

export type MailImportResult =
  | { status: "duplicate"; existing: ImportedInfo[] }
  | { status: "imported"; noteId: string; projectId: string; topicId: string | null; fileIds: string[]; skipped: Array<{ name: string; reason: string }> };

export async function importMail(actor: Actor, raw: MailImportInput, deps: MailDeps = {}): Promise<MailImportResult> {
  await requireMailInbox(actor);
  const input = mailImportInput.parse(raw);
  const place = parseTargetValue(input.target);
  if (!place) throw new ValidationError("Bitte ein Ziel wählen.");
  // Früh prüfen, damit ohne Schreibrecht gar keine Verbindung entsteht (die Dienste prüfen erneut).
  await requireContentRole(actor, place, "EDITOR");

  const { acc, message, messageKey } = await getInboxMessageWithContent(actor, input.ref, deps);
  const existing = (await importsFor(actor, acc.mailboxKey, [messageKey])).get(messageKey) ?? [];
  if (existing.length > 0 && !input.again) return { status: "duplicate", existing };

  const wanted = new Set(input.attachments);
  const files: Array<{ name: string; fileId: string; size: number }> = [];
  const skipped: Array<{ name: string; reason: string }> = [];
  const limit = maxUploadBytes();
  let noteCreated = false;
  try {
    for (const a of message.attachments) {
      if (!wanted.has(a.index)) continue;
      const content = message.contents[a.index];
      if (!content || content.length > limit) {
        skipped.push({ name: a.name, reason: `nicht übernommen (größer als ${formatBytes(limit)})` });
        continue;
      }
      let created: { id: string; name: string; size: number } | null = null;
      for (let n = 1; !created; n++) {
        try {
          created = await createFile(actor, {
            projectId: place.projectId,
            topicId: place.topicId,
            folder: MAIL_ATTACHMENT_FOLDER,
            name: n === 1 ? a.name : numberedName(a.name, n),
            // Wie beim Upload: Der Typ ergibt sich aus der Endung, die Angabe der Mail ist nur Rückfall.
            mimeType: a.contentType,
            content,
            maxBytes: limit,
          });
        } catch (err) {
          if (!(err instanceof ConflictError) || n >= 50) throw err;
        }
      }
      files.push({ name: created.name, fileId: created.id, size: created.size });
    }
    if (message.moreAttachments > 0) skipped.push({ name: `${message.moreAttachments} weitere Anhänge`, reason: `nicht übernommen (höchstens ${MAIL_ATTACHMENTS_MAX} je Mail)` });

    const content = buildMailNoteMarkdown({
      from: message.from,
      to: message.to,
      cc: message.cc,
      date: message.date,
      subject: message.subject,
      text: message.text,
      textTruncated: message.textTruncated,
      attachments: files,
      skipped,
    });
    const title = input.title || defaultNoteTitle(message.subject, message.date);
    const note = await createNote(actor, { projectId: place.projectId, topicId: place.topicId, title, content });
    noteCreated = true;

    await prisma.$transaction(async (tx) => {
      await tx.mailImport.create({ data: { userId: actor.userId, mailboxKey: acc.mailboxKey, messageKey, noteId: note.id } });
      // Kein Betreff, kein Absender: Das AuditLog nennt nur, dass und wohin übernommen wurde.
      await audit(
        {
          actor,
          action: "mail.import",
          entityType: "Note",
          entityId: note.id,
          projectId: place.projectId,
          topicId: place.topicId,
          details: { files: files.length, skipped: skipped.length, again: existing.length > 0 },
        },
        tx,
      );
    });
    return { status: "imported", noteId: note.id, projectId: place.projectId, topicId: place.topicId, fileIds: files.map((f) => f.fileId), skipped };
  } catch (err) {
    // Ohne Notiz keine verwaisten Anhänge: schon angelegte Dateien wieder entfernen.
    if (!noteCreated) for (const f of files) await deleteFile(actor, f.fileId).catch(() => undefined);
    throw err;
  }
}
