/**
 * „Übernehmen“: eine Mail oder ein ganzer Verlauf wird zu EINER Notiz am
 * gewählten Ort, jeder gewählte Anhang (ohne Dubletten) zu einer Datei am
 * selben Ort (Ordner „E-Mail-Anhänge“), in der Notiz verlinkt. Angelegt wird
 * ausschließlich über die Dienste der Inhalte (`createFile`, `createNote`,
 * `updateNote`) — Rechte (EDITOR am Ziel), Größenlimit, MIME-Bestimmung,
 * AuditLog, Index, Termin-Erkennung und KI-Kurzfassung laufen dadurch wie bei
 * jeder Notiz.
 *
 * Doppelte Übernahme wird je Mail erkannt (`MailImport`): Sind alle Mails
 * schon übernommen, kommt der Hinweis auf die vorhandene Notiz zurück; sind
 * es nur einige (neue Mails im Verlauf), der Hinweis „teilweise“ — dann hängt
 * `mode: "append"` die neuen Mails an die vorhandene Notiz an (neue Version,
 * geschützt über `baseVersion`), `again` legt ausdrücklich eine neue an.
 */
import { z } from "zod";

import { requireContentRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { createFile, deleteFile } from "@/lib/content/files";
import { createNote, getNote, updateNote } from "@/lib/content/notes";
import { maxUploadBytes } from "@/lib/content/storage";
import { AccessDeniedError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { parseTargetValue } from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";
import { numberedName } from "@/lib/share/service";
import { publiclySharedTopicIds } from "@/lib/shares/service";

import { requireMailInbox, type MailDeps } from "./account";
import { getInboxThreadWithContent, THREAD_ATTACHMENTS_MAX, type ImportedInfo, type ThreadMail } from "./inbox";
import { MAIL_ATTACHMENTS_MAX, type ParsedMailWithContent } from "./parse";
import {
  buildMailNoteMarkdown,
  buildThreadAppendMarkdown,
  buildThreadNoteMarkdown,
  defaultNoteTitle,
  formatAddress,
  formatBytes,
  formatMailDate,
  MAIL_ATTACHMENT_FOLDER,
  type ThreadNoteMail,
} from "./text";
import { MAIL_THREAD_REF_MAX, parseThreadRef, quotesEarlierMail } from "./thread";

const REF_MESSAGE = "Die Kennung der E-Mail ist ungültig. Bitte den Posteingang neu laden.";

export const mailImportInput = z.object({
  // Kennung einer Mail (`mailRef`) oder eines Verlaufs (`threadRef`, mehrere Mails
  // desselben Postfachs) — lib/mail/thread.ts; Länge und Aufbau geprüft.
  ref: z
    .string()
    .trim()
    .min(1, REF_MESSAGE)
    .max(MAIL_THREAD_REF_MAX, REF_MESSAGE)
    .refine((s) => parseThreadRef(s) !== null, REF_MESSAGE),
  /** Ziel (Projekt bzw. Topic) — nur für eine neue Notiz. */
  target: z.string().trim().max(210).default(""),
  title: z.string().trim().max(200, "Titel ist zu lang (höchstens 200 Zeichen).").default(""),
  /**
   * Gewählte Anhänge: Prüfwert (`hash`, wie in der Anzeige) oder Position in
   * der Liste des Verlaufs ohne Dubletten.
   */
  attachments: z
    .array(z.union([z.number().int().min(0).max(THREAD_ATTACHMENTS_MAX - 1), z.string().regex(/^[0-9a-f]{32}$/, "Ungültige Auswahl der Anhänge.")]))
    .max(THREAD_ATTACHMENTS_MAX)
    .default([]),
  again: z.boolean().default(false),
  /** new = neue Notiz; append = neue Mails an die vorhandene Notiz `noteId` anhängen. */
  mode: z.enum(["new", "append"]).default("new"),
  noteId: z.string().trim().max(100).optional(),
});
export type MailImportInput = z.input<typeof mailImportInput>;

export type MailImportResult =
  | { status: "duplicate"; existing: ImportedInfo[] }
  | { status: "partial"; existing: ImportedInfo[]; newMails: number }
  | {
      status: "imported";
      mode: "new" | "append";
      noteId: string;
      projectId: string;
      topicId: string | null;
      fileIds: string[];
      skipped: Array<{ name: string; reason: string }>;
      /** Übernommene Mails. */
      mails: number;
    };

type Mail = ThreadMail<ParsedMailWithContent>;

function mailLabel(m: Mail): string {
  const date = formatMailDate(m.date);
  const from = m.from[0] ? formatAddress(m.from[0]) : "";
  return [`Mail${date ? ` vom ${date}` : ""}`, from && `von ${from}`].filter(Boolean).join(" ");
}

const STATE_REASON: Record<Exclude<Mail["state"], "loaded">, string> = {
  tooLarge: "nicht übernommen (größer als 25 MB)",
  notLoaded: "nicht übernommen (der Verlauf ist zu groß — bitte einzeln übernehmen)",
  missing: "nicht übernommen (nicht mehr im Ordner)",
};

/**
 * Abschnitte der Notiz: Zitierter Vortext fällt nur weg, wenn er eine frühere
 * Mail des Verlaufs wiederholt — eine Weiterleitung oder ein Zitat von
 * außerhalb bleibt vollständig stehen.
 */
function noteMails(all: Mail[], chosen: Mail[]): ThreadNoteMail[] {
  const loaded = all.filter((m) => m.message !== null);
  return chosen.map((m) => {
    const message = m.message!;
    const earlier = loaded.filter((o) => o !== m && (o.date?.getTime() ?? 0) <= (m.date?.getTime() ?? 0)).map((o) => o.body);
    const omit = m.quoted !== null && quotesEarlierMail(m.quoted, earlier);
    return {
      from: message.from,
      to: message.to,
      cc: message.cc,
      date: message.date ?? m.date,
      subject: message.subject,
      text: omit ? m.body : message.text,
      textTruncated: message.textTruncated,
      quoteOmitted: omit,
    };
  });
}

/**
 * Würden an diese Notiz angehängte Mails öffentlich (Hinweis an „Neue Mails
 * zur Notiz hinzufügen“)? Nur für Notizen, die der Akteur bearbeiten darf —
 * wer dort kein Recht (mehr) hat, erfährt nichts über das Topic.
 */
export async function appendIsPublic(actor: Actor, noteId: string): Promise<boolean> {
  try {
    const note = await getNote(actor, noteId);
    return note.canEdit && (await publiclySharedTopicIds([note.topicId])).size > 0;
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof AccessDeniedError) return false;
    throw err;
  }
}

export async function importMail(actor: Actor, raw: MailImportInput, deps: MailDeps = {}): Promise<MailImportResult> {
  await requireMailInbox(actor);
  const input = mailImportInput.parse(raw);

  // Ziel bzw. vorhandene Notiz früh prüfen, damit ohne Schreibrecht gar keine Verbindung entsteht (die Dienste prüfen erneut).
  let place: { projectId: string; topicId: string | null };
  let appendTo: { id: string; version: number; content: string } | null = null;
  if (input.mode === "append") {
    const note = input.noteId ? await prisma.note.findUnique({ where: { id: input.noteId }, select: { id: true, projectId: true, topicId: true, version: true, content: true } }) : null;
    if (!note) throw new NotFoundError("Notiz nicht gefunden.");
    place = { projectId: note.projectId, topicId: note.topicId };
    await requireContentRole(actor, place, "EDITOR");
    appendTo = note;
  } else {
    const target = parseTargetValue(input.target);
    if (!target) throw new ValidationError("Bitte ein Ziel wählen.");
    place = { projectId: target.projectId, topicId: target.topicId ?? null };
    await requireContentRole(actor, place, "EDITOR");
  }

  const { acc, thread } = await getInboxThreadWithContent(actor, input.ref, deps);
  const present = thread.mails.filter((m) => m.state !== "missing");
  const loaded = thread.mails.filter((m) => m.state === "loaded" && m.message);
  const fresh = loaded.filter((m) => m.imported.length === 0);

  let chosen: Mail[];
  if (appendTo) {
    const target = appendTo;
    // Nur an eine Notiz, in die schon Mails DIESES Verlaufs übernommen wurden.
    if (!thread.imports.some((i) => i.noteId === target.id)) throw new ValidationError("Diese Notiz gehört nicht zu diesem Verlauf.");
    if (fresh.length === 0) return { status: "duplicate", existing: thread.imports };
    chosen = fresh;
  } else {
    if (!input.again && thread.importState === "full") return { status: "duplicate", existing: thread.imports };
    if (!input.again && thread.importState === "partial") return { status: "partial", existing: thread.imports, newMails: present.filter((m) => m.imported.length === 0).length };
    chosen = loaded;
  }
  if (chosen.length === 0) throw new ValidationError("Keine der Mails lässt sich übernehmen (zu groß oder nicht mehr im Ordner).");
  const chosenRefs = new Set(chosen.map((m) => m.ref));

  // Anhänge: Auswahl über Prüfwert oder Position; beim Anhängen nur solche, die neu im Verlauf sind
  // (die Liste ohne Dubletten führt jeden Inhalt bei seiner ERSTEN Mail).
  const wanted = new Set(input.attachments.map((a) => (typeof a === "number" ? thread.attachments[a]?.hash : a)).filter(Boolean));
  const picked = thread.attachments.filter((a) => wanted.has(a.hash) && chosenRefs.has(a.mail));

  const files: Array<{ name: string; fileId: string; size: number }> = [];
  const skipped: Array<{ name: string; reason: string }> = [];
  const limit = maxUploadBytes();
  let noteDone = false;
  try {
    for (const a of picked) {
      const content = thread.mails.find((m) => m.ref === a.mail)?.message?.contents[a.index];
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
    if (thread.moreAttachments > 0) {
      skipped.push({ name: `${thread.moreAttachments} weitere Anhänge`, reason: `nicht übernommen (höchstens ${MAIL_ATTACHMENTS_MAX} je Mail bzw. ${THREAD_ATTACHMENTS_MAX} je Verlauf)` });
    }
    // Mails, die nicht mitkommen, werden genannt — nicht verschwiegen (beim Anhängen nur die neuen).
    for (const m of thread.mails) {
      if (m.state === "loaded" || (appendTo && m.imported.length > 0)) continue;
      skipped.push({ name: mailLabel(m), reason: STATE_REASON[m.state] });
    }

    let noteId: string;
    if (appendTo) {
      const part = buildThreadAppendMarkdown({ subject: thread.subject, participants: thread.participants, mails: noteMails(thread.mails, chosen), attachments: files, skipped, addedAt: new Date() });
      // baseVersion: Wurde die Notiz seit dem Lesen geändert, bricht der Notiz-Dienst ab (nichts wird überschrieben).
      const note = await updateNote(actor, appendTo.id, { content: `${appendTo.content.trimEnd()}\n\n${part}`, baseVersion: appendTo.version });
      noteId = note.id;
    } else if (thread.mails.length === 1) {
      const message = chosen[0].message!;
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
      const note = await createNote(actor, { projectId: place.projectId, topicId: place.topicId, title: input.title || defaultNoteTitle(message.subject, message.date), content });
      noteId = note.id;
    } else {
      const content = buildThreadNoteMarkdown({ subject: thread.subject, participants: thread.participants, mails: noteMails(thread.mails, chosen), attachments: files, skipped });
      const title = input.title || defaultNoteTitle(thread.subject, chosen[chosen.length - 1].date);
      const note = await createNote(actor, { projectId: place.projectId, topicId: place.topicId, title, content });
      noteId = note.id;
    }
    noteDone = true;

    await prisma.$transaction(async (tx) => {
      await tx.mailImport.createMany({ data: chosen.map((m) => ({ userId: actor.userId, mailboxKey: acc.mailboxKey, messageKey: m.messageKey, noteId })) });
      // Kein Betreff, kein Absender: Das AuditLog nennt nur, dass und wohin übernommen wurde.
      await audit(
        {
          actor,
          action: "mail.import",
          entityType: "Note",
          entityId: noteId,
          projectId: place.projectId,
          topicId: place.topicId,
          details: { files: files.length, skipped: skipped.length, again: !appendTo && thread.importState !== "none", mails: chosen.length, ...(appendTo ? { append: true } : {}) },
        },
        tx,
      );
    });
    return { status: "imported", mode: appendTo ? "append" : "new", noteId, projectId: place.projectId, topicId: place.topicId, fileIds: files.map((f) => f.fileId), skipped, mails: chosen.length };
  } catch (err) {
    // Ohne Notiz keine verwaisten Anhänge: schon angelegte Dateien wieder entfernen.
    if (!noteDone) for (const f of files) await deleteFile(actor, f.fileId).catch(() => undefined);
    throw err;
  }
}
