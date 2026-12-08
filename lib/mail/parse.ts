/**
 * Eine Mail (Rohquelle aus IMAP) zerlegen — mit `mailparser`. Ergebnis sind
 * nur bereinigte, begrenzte Werte (lib/mail/text.ts); HTML wird hier in
 * Text umgewandelt und danach verworfen. Nichts davon wird gespeichert.
 */
import { simpleParser, type Attachment, type SimpleParserOptions } from "mailparser";

import { addressesOf, cleanBodyText, cleanHeader, htmlToMailText, safeAttachmentName, SUBJECT_MAX, type MailAddress } from "./text";
import { attachmentHash, parseReferenceIds } from "./thread";

/** Höchstens so viele Anhänge je Mail werden gezeigt bzw. übernommen. */
export const MAIL_ATTACHMENTS_MAX = 30;
/** HTML-Teile darüber werden vor dem Umwandeln gekürzt (Schutz vor Rechenlast). */
const HTML_MAX = 5 * 1024 * 1024;

const PARSER_OPTIONS: SimpleParserOptions = {
  // Text aus HTML macht lib/mail/text.ts (bekannte, geprüfte Regeln), nicht die Bibliothek.
  skipHtmlToText: true,
  skipTextToHtml: true,
  skipImageLinks: true,
  skipTextLinks: true,
  // cid:-Bilder nicht als data:-Adressen ins HTML kopieren (Speicher; HTML wird ohnehin verworfen).
  keepCidLinks: true,
  maxHtmlLengthToParse: HTML_MAX,
  checksumAlgo: false,
};

export type MailAttachmentInfo = {
  /** Position in der Mail (Kennung für die Auswahl beim Übernehmen). */
  index: number;
  name: string;
  contentType: string;
  size: number;
  /** Im Text eingebettet (z. B. Logo einer HTML-Mail). */
  inline: boolean;
  /** Prüfwert der Bytes (Dubletten im Verlauf, Auswahl beim Übernehmen). */
  hash: string;
};

export type ParsedMailMessage = {
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  subject: string;
  from: MailAddress[];
  to: MailAddress[];
  cc: MailAddress[];
  replyTo: MailAddress[];
  date: Date | null;
  text: string;
  textTruncated: boolean;
  /** Text stammt aus einem HTML-Teil (es gab keinen Text-Teil). */
  fromHtml: boolean;
  attachments: MailAttachmentInfo[];
  /** Weitere Anhänge über MAIL_ATTACHMENTS_MAX hinaus (nur gezählt). */
  moreAttachments: number;
};

export type ParsedMailWithContent = ParsedMailMessage & { contents: Buffer[] };

function cleanMessageId(raw: unknown): string | null {
  const id = cleanHeader(raw, 998).replace(/^<|>$/g, "").trim();
  return id || null;
}

/** Zerlegt eine Mail; mit `withContent` zusätzlich die Inhalte der Anhänge (nur zum Übernehmen). */
export async function parseMailSource(source: Buffer, opts: { withContent: true }): Promise<ParsedMailWithContent>;
export async function parseMailSource(source: Buffer, opts?: { withContent?: false }): Promise<ParsedMailMessage>;
export async function parseMailSource(source: Buffer, opts: { withContent?: boolean } = {}): Promise<ParsedMailMessage | ParsedMailWithContent> {
  const parsed = await simpleParser(source, PARSER_OPTIONS);
  let raw = typeof parsed.text === "string" ? parsed.text : "";
  let fromHtml = false;
  if (!raw.trim() && typeof parsed.html === "string" && parsed.html) {
    raw = htmlToMailText(parsed.html.length > HTML_MAX ? parsed.html.slice(0, HTML_MAX) : parsed.html);
    fromHtml = true;
  }
  const body = cleanBodyText(raw);
  const all: Attachment[] = parsed.attachments ?? [];
  const shown = all.slice(0, MAIL_ATTACHMENTS_MAX);
  const attachments = shown.map(
    (a, index): MailAttachmentInfo => ({
      index,
      name: safeAttachmentName(a.filename, index, a.contentType),
      contentType: cleanHeader(a.contentType, 200).toLowerCase() || "application/octet-stream",
      size: a.size ?? a.content?.length ?? 0,
      inline: a.contentDisposition === "inline" || Boolean(a.related),
      hash: attachmentHash(a.content ?? Buffer.alloc(0)),
    }),
  );
  const result: ParsedMailMessage = {
    messageId: cleanMessageId(parsed.messageId),
    inReplyTo: parseReferenceIds(parsed.inReplyTo)[0] ?? null,
    references: parseReferenceIds(parsed.references),
    subject: cleanHeader(parsed.subject ?? "", SUBJECT_MAX),
    from: addressesOf(parsed.from),
    to: addressesOf(parsed.to),
    cc: addressesOf(parsed.cc),
    replyTo: addressesOf(parsed.replyTo),
    date: parsed.date && !Number.isNaN(parsed.date.getTime()) ? parsed.date : null,
    text: body.text,
    textTruncated: body.truncated,
    fromHtml,
    attachments,
    moreAttachments: Math.max(0, all.length - shown.length),
  };
  if (!opts.withContent) return result;
  return { ...result, contents: shown.map((a) => a.content) };
}

export type MailHeaderSummary = {
  messageId: string | null;
  subject: string;
  from: MailAddress[];
  /** Empfänger (begrenzt) — für die Teilnehmer eines Verlaufs. */
  to: MailAddress[];
  cc: MailAddress[];
  inReplyTo: string | null;
  references: string[];
  date: Date | null;
  /** Grobe Schätzung aus dem Content-Type der Mail (multipart/mixed). */
  hasAttachments: boolean;
};

export const EMPTY_HEADER_SUMMARY: MailHeaderSummary = { messageId: null, subject: "", from: [], to: [], cc: [], inReplyTo: null, references: [], date: null, hasAttachments: false };

/** Nur die Kopfzeilen (Liste): Absender, Empfänger, Betreff, Datum, Message-ID, Verweise, Anhänge-Zeichen. */
export async function parseMailHeaders(headers: Buffer): Promise<MailHeaderSummary> {
  // Leerzeile anhängen: mailparser erwartet das Ende des Kopfs.
  const parsed = await simpleParser(Buffer.concat([headers, Buffer.from("\r\n\r\n")]), PARSER_OPTIONS);
  const ct = parsed.headers.get("content-type");
  const type = typeof ct === "object" && ct !== null && "value" in ct ? String(ct.value) : typeof ct === "string" ? ct : "";
  return {
    messageId: cleanMessageId(parsed.messageId),
    subject: cleanHeader(parsed.subject ?? "", SUBJECT_MAX),
    from: addressesOf(parsed.from, 3),
    to: addressesOf(parsed.to, 10),
    cc: addressesOf(parsed.cc, 10),
    inReplyTo: parseReferenceIds(parsed.inReplyTo)[0] ?? null,
    references: parseReferenceIds(parsed.references),
    date: parsed.date && !Number.isNaN(parsed.date.getTime()) ? parsed.date : null,
    hasAttachments: /^multipart\/mixed\b/i.test(type.trim()),
  };
}
