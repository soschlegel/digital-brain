/**
 * E-Mail-Verläufe (rein, ohne Netz und Datenbank — tests/mail/thread.test.ts):
 * Mails eines Postfachs zu Verläufen zusammenfassen, Betreffe bereinigen,
 * zitierten Vortext erkennen, Anhänge eines Verlaufs ohne Dubletten sammeln
 * und die kompakte Kennung eines Verlaufs bauen.
 *
 * Regeln der Verlaufsbildung (docs/komponenten/posteingang.md):
 * 1. **Verweise:** Message-ID, In-Reply-To und References verbinden Mails
 *    (Vereinigung über alle genannten Kennungen). Fehlt eine Zwischen-Mail,
 *    hängen ihre Antworten trotzdem zusammen, weil sie dieselbe Kennung nennen.
 * 2. **Hinweis des Servers:** Liefert der Server eine Verlaufs-Kennung
 *    (Gmail `X-GM-THRID`, `OBJECTID`/`THREADID`), verbindet auch sie.
 * 3. **Rückfall Betreff** — nur für Mails OHNE jeden Verweis und nur, wenn ihr
 *    Betreff ausdrücklich eine Antwort/Weiterleitung ist („Re:“, „AW:“ …):
 *    gleicher bereinigter Betreff UND gemeinsame Teilnehmer UND höchstens
 *    THREAD_SUBJECT_WINDOW_MS nach der Mail, an die sie anschließt. Zwei Mails
 *    ohne Präfix werden nie über den Betreff verbunden — sonst landeten alle
 *    Monatsrechnungen „Rechnung“ eines Absenders in einem Verlauf.
 * Verläufe gibt es nur innerhalb EINES Postfachs (über dessen Ordner/Labels
 * hinweg); Postfächer werden nie gemischt — die Doppel-Erkennung hängt am
 * Postfach, und gleiche Betreffe in Privat und Arbeit sind kein Gespräch.
 */
import { createHash } from "node:crypto";

export const THREAD_SUBJECT_WINDOW_MS = 30 * 24 * 60 * 60_000;
/** Höchstens so viele Mails stehen in der Kennung eines Verlaufs (die neuesten). */
export const MAIL_THREAD_MAX = 50;
/** Größte Länge der Kennung eines Verlaufs (Adresse, Formular). */
export const MAIL_THREAD_REF_MAX = 4000;
/** Kennungen in Kopfzeilen: Länge je Kennung und Zahl der References begrenzt. */
export const MESSAGE_ID_MAX = 250;
export const REFERENCES_MAX = 30;
/** Gemeinsam gemerkte Teilnehmer je Mail (nur Adressen, für den Betreff-Rückfall). */
export const PARTICIPANTS_MAX = 20;

// ---------------------------------------------------------------------------
// Betreff
// ---------------------------------------------------------------------------

// Antwort-/Weiterleitungs-Präfixe, auch mit Zähler („Re[2]:“, „AW(3):“, „Re^2:“).
const REPLY_PREFIX = /^(?:re|aw|wg|fwd|fw|antw|antwort)(?:\s*\[\d{1,3}\]|\s*\(\d{1,3}\)|\^\d{1,3})?\s*[:：]\s*/i;
// Listen- und Kennzeichen in eckigen Klammern am Anfang („[Verein]“, „[EXTERN]“).
const LIST_TAG = /^\[[^[\]]{1,40}\]\s*/;

/** Entfernt Präfixe und Listen-Kennzeichen am Anfang; liefert, ob ein Antwort-Präfix dabei war. */
function stripSubject(subject: string): { rest: string; reply: boolean } {
  let rest = subject.replace(/\s+/g, " ").trim();
  let reply = false;
  for (let i = 0; i < 20; i++) {
    const p = REPLY_PREFIX.exec(rest);
    if (p) {
      rest = rest.slice(p[0].length);
      reply = true;
      continue;
    }
    const t = LIST_TAG.exec(rest);
    // Behutsam: Ein Kennzeichen fällt nur weg, wenn danach noch etwas steht.
    if (t && rest.slice(t[0].length).trim()) {
      rest = rest.slice(t[0].length);
      continue;
    }
    break;
  }
  return { rest: rest.trim(), reply };
}

/** Betreff zum Vergleichen: ohne „Re:/AW:/WG:/Fwd:/Fw:/Antwort:“ (auch mehrfach, gemischt) und Listen-Kennzeichen, klein. */
export function normalizeSubject(subject: string): string {
  return stripSubject(subject).rest.replace(/\s*\((?:fwd|fw)\)\s*$/i, "").toLowerCase();
}

/** Betreff zur Anzeige ohne Präfixe (Listen-Kennzeichen bleiben sichtbar). */
export function displaySubject(subject: string): string {
  let rest = subject.trim();
  for (let i = 0; i < 20; i++) {
    const p = REPLY_PREFIX.exec(rest);
    if (!p) break;
    rest = rest.slice(p[0].length);
  }
  return rest.trim() || subject.trim();
}

/** Gibt sich die Mail im Betreff als Antwort oder Weiterleitung aus? */
export function hasReplyPrefix(subject: string): boolean {
  return stripSubject(subject).reply;
}

// ---------------------------------------------------------------------------
// Verlauf bilden
// ---------------------------------------------------------------------------

export type ThreadCandidate = {
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  subject: string;
  date: Date | null;
  /** Adressen (klein) aus Von/An/Kopie. */
  participants: string[];
  /** Verlaufs-Kennung des Servers (X-GM-THRID/THREADID), falls geliefert. */
  threadHint?: string | null;
};

/** Message-ID zum Vergleichen: ohne <>, begrenzt; leer = keine. */
export function normalizeMessageId(raw: string | null | undefined): string | null {
  const id = (raw ?? "").trim().replace(/^<|>$/g, "").trim();
  return id && id.length <= MESSAGE_ID_MAX && !/\s/.test(id) ? id : null;
}

/** Kennungen aus In-Reply-To/References (Rohtext oder Liste), ohne Doppelte, begrenzt — Wurzel und jüngste bleiben. */
export function parseReferenceIds(raw: unknown): string[] {
  const parts: string[] = [];
  const visit = (v: unknown) => {
    if (typeof v === "string") for (const m of v.matchAll(/<([^<>\s]{1,250})>|([^\s<>,]{1,250}@[^\s<>,]{1,250})/g)) parts.push(m[1] ?? m[2]);
    else if (Array.isArray(v)) v.forEach(visit);
  };
  visit(raw);
  const out: string[] = [];
  for (const p of parts) {
    const id = normalizeMessageId(p);
    if (id && !out.includes(id)) out.push(id);
  }
  return out.length > REFERENCES_MAX ? [out[0], ...out.slice(out.length - (REFERENCES_MAX - 1))] : out;
}

class UnionFind {
  private parent = new Map<string, string>();
  find(x: string): string {
    let root = this.parent.get(x) ?? x;
    if (root === x) {
      if (!this.parent.has(x)) this.parent.set(x, x);
      return x;
    }
    root = this.find(root);
    this.parent.set(x, root);
    return root;
  }
  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(rb, ra);
  }
}

const time = (d: Date | null) => (d && !Number.isNaN(d.getTime()) ? d.getTime() : null);
// Uhren gehen nicht überall gleich: Eine Antwort darf minimal „vor“ der Mail liegen.
const CLOCK_SKEW_MS = 15 * 60_000;

/**
 * Fasst Mails EINES Postfachs zu Verläufen zusammen. Ergebnis: Verläufe als
 * Listen der Eingaben, je Verlauf chronologisch (älteste zuerst), die
 * Verläufe nach ihrer jüngsten Mail sortiert (neueste zuerst). Eine Mail ohne
 * Verlauf ist ein Verlauf mit einem Eintrag.
 */
export function buildThreads<T extends ThreadCandidate>(items: T[]): T[][] {
  const uf = new UnionFind();
  items.forEach((it, i) => {
    const node = `i${i}`;
    uf.find(node);
    const id = normalizeMessageId(it.messageId);
    if (id) uf.union(node, `m:${id}`);
    for (const ref of [it.inReplyTo, ...it.references]) {
      const r = normalizeMessageId(ref);
      if (r) uf.union(node, `m:${r}`);
    }
    if (it.threadHint) uf.union(node, `g:${it.threadHint}`);
  });

  // Rückfall Betreff: nur Mails ohne Verweis, die sich als Antwort ausgeben.
  const subjects = items.map((it) => normalizeSubject(it.subject));
  items.forEach((it, i) => {
    if (normalizeMessageId(it.inReplyTo) || it.references.length > 0) return;
    if (!hasReplyPrefix(it.subject)) return;
    const subject = subjects[i];
    const t = time(it.date);
    if (subject.length < 3 || t === null) return;
    const mine = new Set(it.participants);
    let best = -1;
    let bestGap = Infinity;
    for (let j = 0; j < items.length; j++) {
      if (j === i || subjects[j] !== subject) continue;
      const to = time(items[j].date);
      if (to === null) continue;
      const gap = t - to;
      if (gap < -CLOCK_SKEW_MS || gap > THREAD_SUBJECT_WINDOW_MS) continue;
      if (!items[j].participants.some((p) => mine.has(p))) continue;
      if (Math.abs(gap) < bestGap) {
        best = j;
        bestGap = Math.abs(gap);
      }
    }
    if (best >= 0) uf.union(`i${i}`, `i${best}`);
  });

  const groups = new Map<string, T[]>();
  items.forEach((it, i) => {
    const root = uf.find(`i${i}`);
    const list = groups.get(root) ?? [];
    list.push(it);
    groups.set(root, list);
  });
  const threads = [...groups.values()].map((list) => list.sort((a, b) => (time(a.date) ?? 0) - (time(b.date) ?? 0)));
  const newest = (list: T[]) => time(list[list.length - 1].date) ?? 0;
  return threads.sort((a, b) => newest(b) - newest(a));
}

// ---------------------------------------------------------------------------
// Kennung eines Verlaufs
// ---------------------------------------------------------------------------

export type MailLocation = { folder: string; uidValidity: string; uid: number };

/**
 * Kompakte Kennung mehrerer Mails eines Postfachs:
 * `<Postfach-Id>.<Ordner base64url>.<UIDVALIDITY>-<UID>_<UID>….<Ordner>.<UIDVALIDITY>-<UID>…`
 * — je Ordner ein Abschnitt. Mit einer Mail ist sie genau die Kennung
 * dieser Mail (`mailRef`), alte Adressen bleiben also gültig. Passen nicht
 * alle Mails hinein (MAIL_THREAD_MAX, MAIL_THREAD_REF_MAX), bleiben die
 * zuerst genannten (der Aufrufer gibt die neuesten zuerst).
 */
export function threadRef(accountId: string, mails: MailLocation[]): { ref: string; included: number } {
  const segments: Array<{ key: string; b64: string; uidValidity: string; uids: number[] }> = [];
  let included = 0;
  const render = () => `${accountId}.${segments.map((s) => `${s.b64}.${s.uidValidity}-${s.uids.join("_")}`).join(".")}`;
  for (const m of mails) {
    if (included >= MAIL_THREAD_MAX) break;
    const key = `${m.folder}\0${m.uidValidity}`;
    let seg = segments.find((s) => s.key === key);
    const added = !seg;
    if (!seg) {
      seg = { key, b64: Buffer.from(m.folder, "utf8").toString("base64url"), uidValidity: m.uidValidity, uids: [] };
      segments.push(seg);
    }
    if (seg.uids.includes(m.uid)) continue;
    seg.uids.push(m.uid);
    if (render().length > MAIL_THREAD_REF_MAX) {
      seg.uids.pop();
      if (added) segments.pop();
      break;
    }
    included++;
  }
  return { ref: render(), included };
}

const FOLDER_PATH_MAX = 500;

/** Liest eine Kennung (eine Mail oder ein Verlauf); Unbrauchbares → null. */
export function parseThreadRef(ref: string): { accountId: string; mails: MailLocation[] } | null {
  const s = ref.trim();
  if (!s || s.length > MAIL_THREAD_REF_MAX) return null;
  const parts = s.split(".");
  if (parts.length < 3 || parts.length % 2 !== 1) return null;
  const accountId = parts[0];
  if (!/^[a-z0-9]{1,100}$/i.test(accountId)) return null;
  const mails: MailLocation[] = [];
  const seen = new Set<string>();
  for (let i = 1; i < parts.length; i += 2) {
    const b64 = parts[i];
    const m = /^(\d{1,20})-(\d{1,10}(?:_\d{1,10})*)$/.exec(parts[i + 1]);
    if (!/^[A-Za-z0-9_-]{1,700}$/.test(b64) || !m) return null;
    const folder = Buffer.from(b64, "base64url").toString("utf8");
    if (!folder || folder.length > FOLDER_PATH_MAX || /[\u0000-\u001f\u007f]/.test(folder) || folder.includes("�")) return null;
    for (const raw of m[2].split("_")) {
      const uid = Number(raw);
      if (!(uid > 0 && uid <= 4294967295)) return null;
      const k = `${folder}\0${m[1]}\0${uid}`;
      if (seen.has(k)) continue;
      seen.add(k);
      mails.push({ folder, uidValidity: m[1], uid });
      if (mails.length > MAIL_THREAD_MAX) return null;
    }
  }
  return { accountId, mails };
}

// ---------------------------------------------------------------------------
// Zitierter Vortext
// ---------------------------------------------------------------------------

const ATTRIBUTION = /^\s*(?:am|on|le|el)\s.{4,300}\s(?:schrieb|wrote|a écrit|escribió)\b.{0,80}:\s*$/i;
const ATTRIBUTION_START = /^\s*(?:am|on)\s\S/i;
const ATTRIBUTION_END = /\b(?:schrieb|wrote)\b.{0,80}:\s*$/i;
const NAME_WROTE = /^.{1,200}\s(?:schrieb|wrote)(?:\s.{1,100})?:\s*$/i;
const SEPARATOR = /^\s*-{2,}\s*(?:ursprüngliche nachricht|original message|originalnachricht|weitergeleitete nachricht|forwarded message|nachricht weitergeleitet)\s*-*\s*$/i;
const UNDERSCORES = /^\s*_{10,}\s*$/;
const HEADER_FROM = /^\s*\**(?:von|from)\**:\**\s+\S/i;
const HEADER_OTHER = /^\s*\**(?:gesendet|sent|datum|date|an|to|betreff|subject|cc|kopie)\**:/i;

/**
 * Trennt den eigenen Text einer Mail vom zitierten Vortext (behutsam — im
 * Zweifel bleibt alles sichtbar). Erkannt werden: Einleitungen „Am … schrieb
 * …:“ / „On … wrote:“ (auch über zwei Zeilen), Trenner „-----Ursprüngliche
 * Nachricht-----“, Outlook-Köpfe („Von:“ mit „Gesendet:/An:/Betreff:“ darunter,
 * auch nach einer Unterstrich-Linie) und ein `>`-Zitat, das bis zum Ende
 * reicht. Eingestreute Antworten zwischen `>`-Zeilen bleiben unangetastet.
 * Steht vor dem Zitat kein eigener Text (z. B. reine Weiterleitung), wird
 * nichts abgetrennt.
 */
export function splitQuotedText(text: string): { body: string; quoted: string | null } {
  const lines = text.split("\n");
  const nextNonEmpty = (from: number) => {
    for (let j = from; j < lines.length; j++) if (lines[j].trim()) return j;
    return -1;
  };
  let cut = -1;
  for (let i = 0; i < lines.length && cut < 0; i++) {
    const l = lines[i];
    if (ATTRIBUTION.test(l) || SEPARATOR.test(l)) cut = i;
    else if (ATTRIBUTION_START.test(l) && i + 1 < lines.length && ATTRIBUTION_END.test(lines[i + 1]) && ATTRIBUTION.test(`${l} ${lines[i + 1]}`)) cut = i;
    else if (NAME_WROTE.test(l)) {
      const n = nextNonEmpty(i + 1);
      if (n > 0 && lines[n].trimStart().startsWith(">")) cut = i;
    } else if (HEADER_FROM.test(l)) {
      const window = lines.slice(i + 1, i + 6).filter((x) => HEADER_OTHER.test(x));
      if (window.length >= 2) cut = i > 0 && UNDERSCORES.test(lines[i - 1]) ? i - 1 : i;
    } else if (UNDERSCORES.test(l)) {
      const n = nextNonEmpty(i + 1);
      if (n > 0 && n <= i + 2 && HEADER_FROM.test(lines[n])) cut = i;
    }
  }
  if (cut < 0) {
    // `>`-Zitat bis zum Ende (Antwort oben, Vortext unten).
    let k = lines.length;
    for (let j = lines.length - 1; j >= 0; j--) {
      const t = lines[j].trim();
      if (!t) continue;
      if (t.startsWith(">")) k = j;
      else break;
    }
    if (k < lines.length) cut = k;
  }
  if (cut <= 0) return { body: text, quoted: null };
  const body = lines.slice(0, cut).join("\n").trimEnd();
  const quoted = lines.slice(cut).join("\n").trim();
  if (!body.trim() || !quoted) return { body: text, quoted: null };
  return { body, quoted };
}

function comparable(s: string): string {
  return s
    .split("\n")
    .map((l) => l.replace(/^(\s*>)+/, ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Wiederholt das Zitat den Text einer früheren Mail des Verlaufs? Nur dann
 * darf es in der Notiz wegfallen — sonst (Weiterleitung, Zitat einer Mail,
 * die nicht im Verlauf liegt) ginge Inhalt verloren.
 */
export function quotesEarlierMail(quoted: string, earlierBodies: string[]): boolean {
  const q = comparable(quoted);
  if (!q) return false;
  return earlierBodies.some((b) => {
    const c = comparable(b);
    if (c.length < 5) return false;
    return q.includes(c.slice(0, 120));
  });
}

// ---------------------------------------------------------------------------
// Anhänge eines Verlaufs
// ---------------------------------------------------------------------------

/** Kurzer Prüfwert der Bytes eines Anhangs (Kennung für Auswahl und Dubletten). */
export function attachmentHash(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex").slice(0, 32);
}

/**
 * Wahrscheinlich Signaturbild oder eingebettetes Logo: im Text eingebettet,
 * sehr kleines Bild oder ein typischer Name („image001.png“). Nur eine
 * Vorauswahl — solche Anhänge sind beim Übernehmen zuerst abgewählt.
 */
export function looksLikeSignatureImage(a: { name: string; contentType: string; size: number; inline: boolean }): boolean {
  if (a.inline) return true;
  if (!a.contentType.startsWith("image/")) return false;
  if (a.size <= 10 * 1024) return true;
  return a.size <= 60 * 1024 && /^(?:image|img|logo|signatur|signature|outlook)[-_ ]?\d*\.(?:png|jpe?g|gif|webp)$/i.test(a.name);
}

export type ThreadAttachmentSource = { name: string; contentType: string; size: number; inline: boolean; hash: string };

export type CollectedAttachment<M> = ThreadAttachmentSource & {
  /** Mail, in der der Anhang zuerst vorkommt. */
  mail: M;
  index: number;
  /** In wie vielen Mails des Verlaufs er (gleicher Inhalt) vorkommt. */
  occurrences: number;
  signature: boolean;
};

/**
 * Anhänge aller Mails (chronologisch übergeben) ohne Dubletten: gleicher
 * Inhalt (Prüfwert der Bytes) nur einmal — die erste Fundstelle zählt, die
 * Zahl der Vorkommen wird mitgeführt. Gleicher Name mit anderem Inhalt
 * bleibt zweimal (z. B. korrigierte Fassung).
 */
export function collectThreadAttachments<M>(mails: Array<{ mail: M; attachments: Array<ThreadAttachmentSource & { index: number }> }>, max: number): { list: CollectedAttachment<M>[]; more: number } {
  const byHash = new Map<string, CollectedAttachment<M>>();
  const list: CollectedAttachment<M>[] = [];
  let more = 0;
  for (const m of mails) {
    const inThisMail = new Set<string>();
    for (const a of m.attachments) {
      const seen = byHash.get(a.hash);
      if (seen) {
        if (!inThisMail.has(a.hash)) seen.occurrences++;
        // Erscheint ein Bild einmal als echter Anhang, ist es kein reines Signaturbild.
        if (!a.inline) seen.inline = false;
        inThisMail.add(a.hash);
        continue;
      }
      inThisMail.add(a.hash);
      if (list.length >= max) {
        more++;
        continue;
      }
      const entry: CollectedAttachment<M> = { ...a, mail: m.mail, occurrences: 1, signature: false };
      byHash.set(a.hash, entry);
      list.push(entry);
    }
  }
  for (const e of list) e.signature = looksLikeSignatureImage(e);
  return { list, more };
}
