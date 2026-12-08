/**
 * Reine Funktionen des Posteingangs: Kopfzeilen bereinigen, HTML-Mails in
 * Text umwandeln, Dateinamen von Anhängen entschärfen, Markdown der Notiz
 * bauen, Prüfwerte für „schon übernommen“. Ohne Datenbank, ohne Netz —
 * vollständig in tests/mail/text.test.ts geprüft.
 *
 * Grundsatz: Alles aus einer Mail ist fremde Eingabe. Die Oberfläche zeigt
 * es nur als Text (React-Textknoten), HTML wird nie als HTML ausgegeben, und
 * nichts aus der Mail darf etwas nachladen (Bilder, Tracking-Pixel).
 */
import { createHash } from "node:crypto";

import { Parser } from "htmlparser2";

import { normalizeSubject } from "./thread";

export const SUBJECT_MAX = 300;
export const HEADER_NAME_MAX = 200;
export const ADDRESS_MAX = 320;
export const ADDRESSES_MAX = 50;
/** Text einer Mail (Anzeige und Notiz); darüber wird gekürzt. */
export const BODY_TEXT_MAX = 200_000;
export const ATTACHMENT_NAME_MAX = 180;
/** Ordner der Anhänge am Zielort (wie „Notizen-Anhänge“ beim Editor). */
export const MAIL_ATTACHMENT_FOLDER = "E-Mail-Anhänge";

// Steuerzeichen, unsichtbare Zeichen und Richtungs-Steuerzeichen (Bidi), mit
// denen sich Absender oder Dateinamen fälschen ließen (U+202E dreht z. B.
// „rechnung<U+202E>fdp.exe“ in der Anzeige zu „rechnungexe.pdf“). Als
// Code-Punkte gebaut: Einige dieser Zeichen sind Zeilentrenner und dürfen
// nicht roh im Quelltext stehen.
function charClass(ranges: Array<[number, number]>, suffix = ""): RegExp {
  const hex = (n: number) => "\\u" + n.toString(16).padStart(4, "0");
  const body = ranges.map(([a, b]) => (a === b ? hex(a) : hex(a) + "-" + hex(b))).join("");
  return new RegExp("[" + body + "]" + suffix, "g");
}
const INVISIBLE = charClass([[0x00, 0x08], [0x0b, 0x0c], [0x0e, 0x1f], [0x7f, 0x9f], [0xad, 0xad], [0x61c, 0x61c], [0x180e, 0x180e], [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x2064], [0x2066, 0x206f], [0xfeff, 0xfeff], [0xfff9, 0xfffb]]);
const LINE_SPACES = charClass([[0x20, 0x20], [0x09, 0x09], [0xa0, 0xa0], [0x2000, 0x200a], [0x202f, 0x202f], [0x205f, 0x205f], [0x3000, 0x3000]], "+");

function cap(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** Eine Kopfzeile als einzeiliger, bereinigter, begrenzter Text. */
export function cleanHeader(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return cap(value.replace(/\r?\n|\r|\t/g, " ").replace(INVISIBLE, "").replace(LINE_SPACES, " ").trim(), max);
}

/** Text einer Mail: Zeilenenden vereinheitlichen, Unsichtbares raus, höchstens eine Leerzeile am Stück. */
export function cleanBodyText(s: string, max = BODY_TEXT_MAX): { text: string; truncated: boolean } {
  const text = s
    .replace(/\r\n?/g, "\n")
    .replace(INVISIBLE, (c) => (c === "\t" ? c : ""))
    .split("\n")
    .map((l) => l.replace(/[ \t\xa0]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (text.length <= max) return { text, truncated: false };
  return { text: text.slice(0, max).trimEnd(), truncated: true };
}

export type MailAddress = { name: string; address: string };

type AddressLike = { name?: string; address?: string; group?: AddressLike[] };
type AddressObjectLike = { value?: AddressLike[] };

/** Adressen aus mailparser (auch Gruppen, auch mehrere Kopfzeilen), bereinigt und begrenzt. */
export function addressesOf(obj: AddressObjectLike | AddressObjectLike[] | undefined | null, max = ADDRESSES_MAX): MailAddress[] {
  const out: MailAddress[] = [];
  const visit = (list: AddressLike[] | undefined) => {
    for (const a of list ?? []) {
      if (out.length >= max) return;
      if (a.group) visit(a.group);
      else {
        const address = cleanHeader(a.address ?? "", ADDRESS_MAX);
        const name = cleanHeader(a.name ?? "", HEADER_NAME_MAX);
        if (address || name) out.push({ name, address });
      }
    }
  };
  for (const o of Array.isArray(obj) ? obj : obj ? [obj] : []) visit(o.value);
  return out;
}

/** „Name (adresse)“ bzw. nur eins von beiden. */
export function formatAddress(a: MailAddress): string {
  if (a.name && a.address && a.name !== a.address) return `${a.name} (${a.address})`;
  return a.name || a.address;
}

// ---------------------------------------------------------------------------
// Links in Text
// ---------------------------------------------------------------------------

/** Erlaubte Ziele von Links aus Mails: nur http/https/mailto. */
export function safeMailHref(raw: string): string | null {
  const s = raw.trim();
  if (!/^(https?:\/\/|mailto:)/i.test(s) || s.length > 2048 || /[\s<>"]/.test(s)) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:" && u.protocol !== "mailto:") return null;
    if ((u.protocol === "http:" || u.protocol === "https:") && (u.username || u.password)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export type TextSegment = { kind: "text"; text: string } | { kind: "link"; text: string; href: string };

const URL_IN_TEXT = /\b(?:https?:\/\/|mailto:)[^\s<>"'`]+/gi;

/**
 * Text in Abschnitte zerlegen, Adressen (http/https/mailto) als Links — für
 * die Anzeige als React-Knoten (nie als HTML). Satzzeichen am Ende gehören
 * nicht zur Adresse.
 */
export function linkifyText(text: string): TextSegment[] {
  const out: TextSegment[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_IN_TEXT)) {
    let raw = m[0];
    while (/[.,;:!?)\]}>]$/.test(raw)) raw = raw.slice(0, -1);
    const start = m.index ?? 0;
    const href = safeMailHref(raw);
    if (!href) continue;
    if (start > last) out.push({ kind: "text", text: text.slice(last, start) });
    out.push({ kind: "link", text: raw, href });
    last = start + raw.length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

// ---------------------------------------------------------------------------
// HTML → Text
// ---------------------------------------------------------------------------

/** Elemente, deren Inhalt nie in den Text kommt. */
const SKIP = new Set(["head", "title", "script", "style", "noscript", "template", "svg", "math", "iframe", "object", "embed", "canvas", "video", "audio", "select", "button"]);
const BLOCK = new Set([
  "p",
  "div",
  "section",
  "article",
  "main",
  "header",
  "footer",
  "nav",
  "aside",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "dl",
  "dt",
  "dd",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "blockquote",
  "pre",
  "figure",
  "figcaption",
  "address",
  "form",
  "fieldset",
  "center",
]);

/**
 * Wandelt eine HTML-Mail in lesbaren Text um (htmlparser2, robust gegen
 * kaputtes HTML; Entities werden aufgelöst). Skripte, Stile und Kopf fallen
 * weg; Bilder werden NIE geladen — von ihnen bleibt höchstens der
 * Alternativtext als „[Bild: …]“. Links bleiben als „Text <Adresse>“, aber
 * nur mit http/https/mailto. Absätze, Zeilenumbrüche, Listen und
 * Tabellenzellen werden zu Zeilen bzw. Trennern.
 */
export function htmlToMailText(html: string): string {
  const parts: string[] = [];
  let skipDepth = 0;
  let preDepth = 0;
  // Je offenem <a>: Ziel und Stelle in `parts`, ab der sein Text steht.
  const links: Array<{ href: string | null; start: number }> = [];
  const push = (s: string) => {
    if (skipDepth === 0) parts.push(s);
  };
  const newline = (n = 1) => {
    if (skipDepth === 0) parts.push("\n".repeat(n));
  };
  const parser = new Parser(
    {
      onopentag(name, attrs) {
        if (SKIP.has(name)) {
          skipDepth++;
          return;
        }
        if (skipDepth > 0) return;
        if (name === "br") newline();
        else if (name === "hr") push("\n――――\n");
        else if (name === "li") push("\n- ");
        else if (name === "td" || name === "th") push(" ");
        else if (name === "pre") {
          preDepth++;
          newline(2);
        } else if (BLOCK.has(name)) newline(name === "p" || /^h[1-6]$/.test(name) || name === "blockquote" ? 2 : 1);
        else if (name === "img") {
          const alt = (attrs.alt ?? "").replace(/\s+/g, " ").trim();
          if (alt) push(`[Bild: ${alt.slice(0, 200)}]`);
        } else if (name === "a") {
          links.push({ href: attrs.href ? safeMailHref(attrs.href) : null, start: parts.length });
        }
      },
      ontext(text) {
        if (skipDepth > 0) return;
        push(preDepth > 0 ? text : text.replace(/[ \t\r\n\f]+/g, " "));
      },
      onclosetag(name) {
        if (SKIP.has(name)) {
          skipDepth = Math.max(0, skipDepth - 1);
          return;
        }
        if (skipDepth > 0) return;
        if (name === "a") {
          const link = links.pop();
          if (link?.href) {
            const label = parts.slice(link.start).join("").replace(/\s+/g, " ").trim();
            const shown = link.href.replace(/^mailto:/i, "");
            // Steht die Adresse schon als Text da, nicht doppelt anhängen.
            if (!label.includes(shown)) push(label ? ` <${link.href}>` : `<${link.href}>`);
          }
        } else if (name === "pre") {
          preDepth = Math.max(0, preDepth - 1);
          newline(2);
        } else if (BLOCK.has(name)) newline(name === "p" || /^h[1-6]$/.test(name) || name === "blockquote" ? 2 : 1);
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  parser.write(html);
  parser.end();
  return parts
    .join("")
    .split("\n")
    .map((l) => l.replace(/[ \t\xa0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------------------------------------------------------------------------
// Anhänge
// ---------------------------------------------------------------------------

const MIME_EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "text/plain": "txt",
  "text/calendar": "ics",
  "text/html": "html",
  "text/csv": "csv",
  "application/zip": "zip",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "message/rfc822": "eml",
};

/**
 * Dateiname eines Anhangs, sicher als Name in der App: nur der letzte
 * Bestandteil (kein Pfad, weder / noch \), ohne Steuer- und
 * Richtungszeichen, ohne führende Punkte, begrenzt (Endung bleibt). Fehlt
 * er, entsteht „anhang-<n>.<endung>“ aus dem Inhaltstyp.
 */
export function safeAttachmentName(raw: string | null | undefined, index: number, contentType?: string | null): string {
  let name = (raw ?? "").normalize("NFC").replace(INVISIBLE, "").replace(/[\r\n\t]/g, " ");
  name = name.split(/[/\\]/).pop() ?? "";
  name = name.replace(/[<>:"|?*]/g, "_").replace(/\s+/g, " ").trim().replace(/^\.+/, "").trim();
  if (!name || name === "." || name === "..") {
    const ext = MIME_EXT[(contentType ?? "").toLowerCase().split(";")[0].trim()];
    return `anhang-${index + 1}${ext ? `.${ext}` : ""}`;
  }
  if (name.length > ATTACHMENT_NAME_MAX) {
    const dot = name.lastIndexOf(".");
    const ext = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : "";
    name = `${name.slice(0, ATTACHMENT_NAME_MAX - ext.length).trimEnd()}${ext}`;
  }
  return name;
}

// ---------------------------------------------------------------------------
// Prüfwerte
// ---------------------------------------------------------------------------

function sha256(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

/** Kennung des Postfachs: Host und Benutzername (klein) — ohne Passwort. */
export function mailboxKeyOf(host: string, username: string): string {
  return sha256(`imap\0${host.trim().toLowerCase()}\0${username.trim().toLowerCase()}`);
}

/**
 * Kennung einer Mail für „schon übernommen“: die Message-ID (ohne <>, Groß-
 * und Kleinschreibung bleibt — sie ist laut RFC so zu vergleichen). Ohne
 * Message-ID ersatzweise Ordner, UIDVALIDITY und UID.
 */
export function messageKeyOf(messageId: string | null | undefined, fallback: { folder: string; uidValidity: string; uid: number }): string {
  const id = (messageId ?? "").trim().replace(/^<|>$/g, "").trim();
  if (id) return sha256(`mid\0${id}`);
  return sha256(`uid\0${fallback.folder}\0${fallback.uidValidity}\0${fallback.uid}`);
}

// ---------------------------------------------------------------------------
// Notiz
// ---------------------------------------------------------------------------

/** Text für Markdown entschärfen (Kopfzeilen, Dateinamen): keine Hervorhebung, keine Links, kein HTML. */
export function escapeMarkdownInline(s: string): string {
  return s.replace(/[\\`*_{}[\]()<>#+!|~]/g, (c) => `\\${c}`).replace(/^(\s*)([-=])/, "$1\\$2");
}

/**
 * Text einer Mail für die Notiz: Er bleibt Markdown (Absätze, Zitate,
 * Aufgaben-Zeilen wirken wie gewohnt), aber eingebettete Bilder
 * (`![…](…)`) werden zu gewöhnlichem Text — sonst lüde die gelesene Notiz
 * ein Bild (Tracking-Pixel) von einem fremden Server. Rohes HTML rendert der
 * Markdown-Baustein ohnehin nie.
 */
export function neutralizeMailMarkdown(text: string): string {
  return text.replace(/!\[/g, "!\\[");
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

export function formatMailDate(d: Date | null | undefined, timeZone = "Europe/Berlin"): string {
  if (!d || Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("de-DE", { timeZone, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export type MailNoteInput = {
  from: MailAddress[];
  to: MailAddress[];
  cc: MailAddress[];
  date: Date | null;
  subject: string;
  text: string;
  textTruncated: boolean;
  attachments: Array<{ name: string; fileId: string; size: number }>;
  /** Anhänge, die nicht übernommen wurden (zu groß, nicht gewählt …), nur zur Erwähnung. */
  skipped?: Array<{ name: string; reason: string }>;
};

/**
 * Markdown der Notiz: Kopf mit Von/An/Datum/Betreff, darunter der Text,
 * am Ende die Anhänge als Verweise auf die Dateien (stabile Adressen
 * `/verweis/datei/<id>`, daraus entsteht „Verwendet in“).
 *
 * Das Datum steht als Inline-Code: Die Termin-Erkennung lässt Code aus —
 * sonst schlüge sie das Empfangsdatum jeder Mail als Termin vor.
 */
export function buildMailNoteMarkdown(m: MailNoteInput): string {
  const list = addressList;
  const head: string[] = [];
  if (m.from.length) head.push(`**Von:** ${list(m.from)}`);
  if (m.to.length) head.push(`**An:** ${list(m.to)}`);
  if (m.cc.length) head.push(`**Kopie:** ${list(m.cc)}`);
  const date = formatMailDate(m.date);
  if (date) head.push(`**Datum:** \`${date}\``);
  if (m.subject) head.push(`**Betreff:** ${escapeMarkdownInline(m.subject)}`);
  const out: string[] = [];
  // Zwei Leerzeichen am Zeilenende = Zeilenumbruch im selben Absatz.
  if (head.length) out.push(head.join("  \n"), "---");
  out.push(m.text ? neutralizeMailMarkdown(m.text) : "_(Die Mail enthält keinen Text.)_");
  if (m.textTruncated) out.push(`_(Text gekürzt — die Mail war länger als ${BODY_TEXT_MAX.toLocaleString("de-DE")} Zeichen.)_`);
  const block = attachmentBlock("Anhänge", m.attachments, m.skipped);
  if (block) out.push("---", block);
  return `${out.join("\n\n")}\n`;
}

const addressList = (as: MailAddress[]) => as.map((a) => escapeMarkdownInline(formatAddress(a))).join(", ");

function attachmentBlock(title: string, attachments: MailNoteInput["attachments"], skipped: MailNoteInput["skipped"]): string | null {
  if (!attachments.length && !skipped?.length) return null;
  const lines = attachments.map((a) => `- [${escapeMarkdownInline(a.name)}](/verweis/datei/${encodeURIComponent(a.fileId)}) (${formatBytes(a.size)})`);
  for (const s of skipped ?? []) lines.push(`- ${escapeMarkdownInline(s.name)} — ${s.reason}`);
  return `**${title}:**\n\n${lines.join("\n")}`;
}

/** Eine Mail des Verlaufs für die Notiz. `quoteOmitted`: zitierter Vortext (Wiederholung einer früheren Mail) ist weggelassen. */
export type ThreadNoteMail = {
  from: MailAddress[];
  to: MailAddress[];
  cc: MailAddress[];
  date: Date | null;
  subject: string;
  text: string;
  textTruncated: boolean;
  quoteOmitted: boolean;
};

export const QUOTE_OMITTED_NOTE = "_(Zitierter Text der vorherigen Mail ausgelassen.)_";

/**
 * Abschnitt einer Mail: Zwischenüberschrift mit Datum (Inline-Code, siehe
 * oben) und Absender, darunter An/Kopie und — nur wenn er vom Verlauf
 * abweicht — der Betreff, dann der Text.
 */
function threadMailSection(m: ThreadNoteMail, threadSubject: string): string {
  const date = formatMailDate(m.date);
  const sender = m.from.length ? addressList(m.from) : "(unbekannter Absender)";
  const out = [`## ${date ? `\`${date}\` — ` : ""}${sender}`];
  const meta: string[] = [];
  if (m.to.length) meta.push(`**An:** ${addressList(m.to)}`);
  if (m.cc.length) meta.push(`**Kopie:** ${addressList(m.cc)}`);
  if (m.subject && normalizeSubject(m.subject) !== normalizeSubject(threadSubject)) meta.push(`**Betreff:** ${escapeMarkdownInline(m.subject)}`);
  if (meta.length) out.push(meta.join("  \n"));
  out.push(m.text ? neutralizeMailMarkdown(m.text) : "_(Die Mail enthält keinen Text.)_");
  if (m.textTruncated) out.push(`_(Text gekürzt — die Mail war länger als ${BODY_TEXT_MAX.toLocaleString("de-DE")} Zeichen.)_`);
  if (m.quoteOmitted) out.push(QUOTE_OMITTED_NOTE);
  return out.join("\n\n");
}

export type ThreadNoteInput = {
  subject: string;
  participants: MailAddress[];
  /** Chronologisch, älteste zuerst. */
  mails: ThreadNoteMail[];
  attachments: MailNoteInput["attachments"];
  skipped?: MailNoteInput["skipped"];
};

/**
 * Markdown einer Notiz aus einem ganzen Verlauf: Kopf (Betreff, Teilnehmer,
 * Zeitraum, Zahl der Mails), dann je Mail ein Abschnitt (älteste zuerst),
 * am Ende die Anhänge ohne Dubletten. Zitierter Vortext ist schon vom
 * Aufrufer weggelassen (`quoteOmitted`); einklappbare Blöcke kann der
 * Markdown-Baustein nicht (kein HTML), deshalb fällt er ganz weg.
 */
export function buildThreadNoteMarkdown(t: ThreadNoteInput): string {
  const head: string[] = [];
  if (t.subject) head.push(`**Betreff:** ${escapeMarkdownInline(t.subject)}`);
  if (t.participants.length) head.push(`**Teilnehmer:** ${addressList(t.participants)}`);
  const dates = t.mails.map((m) => formatMailDate(m.date)).filter(Boolean);
  if (dates.length) head.push(`**Zeitraum:** \`${dates[0]}\`${dates.length > 1 ? ` – \`${dates[dates.length - 1]}\`` : ""}`);
  head.push(`**Mails:** ${t.mails.length}`);
  const out = [head.join("  \n"), "---", ...t.mails.map((m) => threadMailSection(m, t.subject))];
  const block = attachmentBlock("Anhänge", t.attachments, t.skipped);
  if (block) out.push("---", block);
  return `${out.join("\n\n")}\n`;
}

/** Anzuhängender Teil für „Neue Mails zur Notiz hinzufügen“ (an das Ende der vorhandenen Notiz). */
export function buildThreadAppendMarkdown(t: ThreadNoteInput & { addedAt: Date }): string {
  const count = t.mails.length === 1 ? "1 neue Mail" : `${t.mails.length} neue Mails`;
  const out = ["---", `**Verlauf fortgesetzt:** ${count}, hinzugefügt \`${formatMailDate(t.addedAt)}\``, ...t.mails.map((m) => threadMailSection(m, t.subject))];
  const block = attachmentBlock("Weitere Anhänge", t.attachments, t.skipped);
  if (block) out.push(block);
  return `${out.join("\n\n")}\n`;
}

/** Titel der Notiz: Vorgabe Betreff, sonst „E-Mail vom <Datum>“. */
export function defaultNoteTitle(subject: string, date: Date | null): string {
  const s = cleanHeader(subject, 200);
  if (s) return s;
  const d = formatMailDate(date);
  return d ? `E-Mail vom ${d}` : "E-Mail";
}
