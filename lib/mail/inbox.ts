/**
 * Posteingang lesen: Liste der gewählten Ordner bzw. Gmail-Labels (neueste
 * zuerst, seitenweise, filterbar nach Ordner) und eine einzelne Mail. Live
 * beim Aufruf über IMAP (lib/mail/imap.ts, harte Zeitlimits) — die Liste mit
 * kurzem Zwischenspeicher im Speicher (lib/mail/cache.ts), eine Mail immer
 * frisch und nie gespeichert.
 *
 * Warum live statt Worker-Job: Der Nutzer will sehen, was JETZT im Ordner
 * liegt (er hat die Mail eben verschoben); ein Job hätte erst nach dem
 * nächsten Lauf etwas zu zeigen und müsste Kopfzeilen in der Datenbank
 * halten. Der Worker bleibt unberührt (Issue #60, lange blockierende Jobs);
 * die Web-Anfrage wartet höchstens IMAP_SESSION_DEADLINE_MS.
 *
 * Dieselbe Mail in mehreren Labels (Gmail legt sie dann in mehrere Ordner)
 * erscheint je Postfach einmal — erkannt an der Message-ID —, mit allen
 * Ordnern. Mehrere Postfächer stehen in EINER Liste, jede Mail mit ihrem
 * Postfach gekennzeichnet.
 */
import type { Actor } from "@/lib/access";
import { isAppError, NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { getMailThreads } from "@/lib/preferences/service";

import { accountFingerprint, loadMailAccount, loadMailAccounts, recordMailState, requireMailRate, type LoadedAccount, type MailDeps } from "./account";
import { clearMailCache, getCachedInbox, setCachedInbox, type CachedInbox, type MailListItem } from "./cache";
import { isMailError, MailError } from "./errors";
import { expandFolders, folderLabel, mailRef, parseMailRef } from "./folders";
import { listFolders, MAIL_MAX_BYTES, openFolderReadOnly, withImap } from "./imap";
import { EMPTY_HEADER_SUMMARY, MAIL_ATTACHMENTS_MAX, parseMailHeaders, parseMailSource, type MailHeaderSummary, type ParsedMailMessage, type ParsedMailWithContent } from "./parse";
import { messageKeyOf, type MailAddress } from "./text";
import {
  buildThreads,
  collectThreadAttachments,
  displaySubject,
  normalizeMessageId,
  PARTICIPANTS_MAX,
  parseThreadRef,
  splitQuotedText,
  threadRef,
  type CollectedAttachment,
  type MailLocation,
} from "./thread";

export const INBOX_PAGE_SIZE = 25;
/** Je Ordner werden höchstens so viele (die neuesten) Mails geholt. */
export const INBOX_PER_FOLDER_MAX = 100;
/** Insgesamt höchstens so viele Mails in der Liste. */
export const INBOX_TOTAL_MAX = 500;
/** Verlauf ansehen: so viele (die neuesten) Mails werden vollständig geladen, ältere auf Wunsch („alle laden“). */
export const THREAD_VIEW_FULL = 10;
/** Verlauf ansehen/übernehmen: höchstens so viele Bytes Mails zusammen (Speicher, Zeitlimit der Sitzung). */
export const THREAD_BYTES_MAX = 50 * 1024 * 1024;
/** Höchstens so viele verschiedene Anhänge je Verlauf (nach dem Entfernen der Dubletten). */
export const THREAD_ATTACHMENTS_MAX = 2 * MAIL_ATTACHMENTS_MAX;

const HEADER_FIELDS = ["from", "to", "cc", "subject", "date", "message-id", "in-reply-to", "references", "content-type"];

export { mailRef, parseMailRef };

export type ImportedInfo = { noteId: string; createdAt: Date };

/** Übernahme eines Eintrags: nichts, alle Mails oder nur ein Teil (neue Mails seit der Übernahme). */
export type ImportState = "none" | "partial" | "full";

export type InboxItem = MailListItem & {
  accountId: string;
  accountLabel: string;
  /** Jüngste Notiz, in die (eine Mail) des Eintrags übernommen wurde. */
  imported: ImportedInfo | null;
  importState: ImportState;
  folderLabels: string[];
  /** Mails im Eintrag (1 = einzelne Mail). */
  count: number;
  /** Absender der Mails des Verlaufs (Name oder Adresse, ohne Doppelte, älteste zuerst). */
  senders: string[];
  /** Mails des Verlaufs, die wegen der Längengrenze der Kennung fehlen (die ältesten). */
  omitted: number;
};

/** Ein Eintrag der Liste vor dem Nachschlagen von „übernommen“: eine Mail oder ein Verlauf. */
type Entry = MailListItem & { count: number; senders: string[]; omitted: number; keys: string[] };

const senderOf = (a: MailAddress | undefined) => (a ? a.name || a.address : "");

/**
 * Einträge eines Postfachs: je Verlauf einer (Kennung über alle seine Mails,
 * Betreff der ersten Mail ohne „Re:“, Datum der jüngsten, Ordner und
 * Anhänge-Zeichen über alle) — oder flach je Mail.
 */
export function inboxEntries(accountId: string, items: MailListItem[], threads: boolean): Entry[] {
  if (!threads) return items.map((it) => ({ ...it, count: 1, senders: [senderOf(it.from[0])].filter(Boolean), omitted: 0, keys: [it.messageKey] }));
  return buildThreads(items).map((list): Entry => {
    const newest = list[list.length - 1];
    if (list.length === 1) return { ...newest, count: 1, senders: [senderOf(newest.from[0])].filter(Boolean), omitted: 0, keys: [newest.messageKey] };
    const newestFirst = [...list].reverse();
    const locations = newestFirst.map((m) => parseMailRef(m.ref)).filter((l): l is NonNullable<typeof l> => l !== null);
    const { ref, included } = threadRef(accountId, locations);
    const inRef = newestFirst.slice(0, included);
    const senders: string[] = [];
    for (const m of list) {
      const s = senderOf(m.from[0]);
      if (s && !senders.includes(s)) senders.push(s);
    }
    const folders: string[] = [];
    for (const m of inRef) for (const f of m.folders) if (!folders.includes(f)) folders.push(f);
    const first = inRef[inRef.length - 1];
    return {
      ...newest,
      ref,
      subject: displaySubject(first.subject || newest.subject),
      size: inRef.reduce((n, m) => n + m.size, 0),
      hasAttachments: inRef.some((m) => m.hasAttachments),
      folders,
      count: inRef.length,
      senders,
      omitted: list.length - included,
      keys: inRef.map((m) => m.messageKey),
    };
  });
}

/** Übernahme-Zustand eines Eintrags aus den Zuordnungen seiner Mails. */
function importStateOf(keys: string[], imports: Map<string, ImportedInfo[]>): { state: ImportState; latest: ImportedInfo | null } {
  let latest: ImportedInfo | null = null;
  let done = 0;
  for (const k of keys) {
    const list = imports.get(k);
    if (!list?.length) continue;
    done++;
    if (!latest || list[0].createdAt > latest.createdAt) latest = list[0];
  }
  return { state: done === 0 ? "none" : done === keys.length ? "full" : "partial", latest };
}

/** Stand eines Postfachs in der Liste: abgefragte Ordner oder der Fehler, der nur dieses Postfach trifft. */
export type InboxAccountState = {
  id: string;
  label: string;
  /** Abgefragte Ordner (Pfad, Anzeige, Zahl der Mails). */
  folders: Array<{ path: string; label: string; total: number }>;
  missing: string[];
  capped: number;
  truncated: boolean;
  /** Fester Fehlertext („Anmeldung abgelehnt …“) oder null. */
  error: string | null;
  /** Noch kein Ordner gewählt. */
  noFolders: boolean;
  fetchedAt: Date | null;
  fromCache: boolean;
};

export type InboxPage = {
  accounts: InboxAccountState[];
  /** Gefiltertes Postfach bzw. Ordner (oder null = alle). */
  filterAccount: string | null;
  filterFolder: string | null;
  /** Verläufe zusammengefasst (Einstellung der Person bzw. Vorgabe des Aufrufers). */
  threads: boolean;
  /** Einträge (Verläufe bzw. Mails) … */
  total: number;
  /** … und Mails darin. */
  mailCount: number;
  page: number;
  pageCount: number;
  items: InboxItem[];
};

/** Zuordnungen „übernommen → Notiz“ des Akteurs (jüngste zuerst) zu den Prüfwerten. */
export async function importsFor(actor: Actor, mailboxKey: string, messageKeys: string[]): Promise<Map<string, ImportedInfo[]>> {
  const out = new Map<string, ImportedInfo[]>();
  if (messageKeys.length === 0) return out;
  const rows = await prisma.mailImport.findMany({
    where: { userId: actor.userId, mailboxKey, messageKey: { in: [...new Set(messageKeys)] } },
    orderBy: { createdAt: "desc" },
    select: { messageKey: true, noteId: true, createdAt: true },
  });
  for (const r of rows) {
    const list = out.get(r.messageKey) ?? [];
    list.push({ noteId: r.noteId, createdAt: r.createdAt });
    out.set(r.messageKey, list);
  }
  return out;
}

/**
 * Für Seitenleiste und Übersicht (docs/komponenten/oberflaeche.md): wie viele
 * Mails der gewählten Ordner ALLER eigenen Postfächer noch nicht übernommen
 * sind — ausschließlich aus dem Zwischenspeicher, nie per IMAP (das kostete
 * bei jedem Seitenaufruf Sekunden). `null`, solange keines der Postfächer in
 * den letzten Minuten abgerufen wurde; Postfächer ohne frische Liste zählen
 * dann nicht mit. Ob der Posteingang erlaubt ist, prüft der Aufrufer vorher
 * über `mailInboxNavState`.
 */
export async function cachedPendingMail(actor: Actor): Promise<{ count: number; folders: string[] } | null> {
  const accounts = await prisma.mailAccount.findMany({
    where: { userId: actor.userId },
    orderBy: { createdAt: "asc" },
    select: { id: true, mailboxKey: true, port: true, folders: true },
  });
  let count = 0;
  let found = false;
  const folders: string[] = [];
  const threads = accounts.length ? await getMailThreads(actor.userId) : true;
  for (const a of accounts) {
    const cached = getCachedInbox(actor.userId, a.id, accountFingerprint(a));
    if (!cached) continue;
    found = true;
    const imports = await importsFor(actor, a.mailboxKey, cached.value.items.map((i) => i.messageKey));
    // Gezählt werden Einträge wie in der Liste: ein Verlauf zählt, solange eine seiner Mails fehlt.
    count += inboxEntries(a.id, cached.value.items, threads).filter((e) => importStateOf(e.keys, imports).state !== "full").length;
    for (const f of cached.value.folders) {
      const label = folderLabel(f.path, f.delimiter);
      if (!folders.includes(label)) folders.push(label);
    }
  }
  return found ? { count, folders } : null;
}

/**
 * Eine Seite der gemeinsamen Liste aller eigenen Postfächer (neueste
 * zuerst). Jedes Postfach wird für sich abgerufen — parallel, in eigener
 * IMAP-Sitzung mit eigener Frist und eigenem Zwischenspeicher. Scheitert
 * eines (Anmeldung, Zeitlimit …), steht sein Fehler in `accounts`, die
 * anderen erscheinen trotzdem. `refresh` umgeht den Zwischenspeicher; ein
 * Aufruf mit mindestens einem Abruf zählt EINMAL zur Begrenzung `mailFetch`.
 * Filter: `account` (Postfach-Id), `folder` (Ordner dieses Postfachs).
 */
export async function listInbox(
  actor: Actor,
  opts: { page?: number; refresh?: boolean; account?: string | null; folder?: string | null; threads?: boolean } = {},
  deps: MailDeps = {},
): Promise<InboxPage> {
  const loadedList = await loadMailAccounts(actor);
  const threads = opts.threads ?? (await getMailThreads(actor.userId));
  if (loadedList.length === 0) throw new NotFoundError("Es ist noch kein Postfach verbunden (Einstellungen → Posteingang).");
  if (opts.refresh) clearMailCache(actor.userId);

  type Result = { state: InboxAccountState; data: CachedInbox | null; acc: LoadedAccount | null };
  const pending: Array<{ acc: LoadedAccount; index: number }> = [];
  const results: Result[] = loadedList.map((entry, index) => {
    if (!("account" in entry)) {
      return { acc: null, data: null, state: { id: entry.id, label: entry.label, folders: [], missing: [], capped: 0, truncated: false, error: entry.error, noFolders: false, fetchedAt: null, fromCache: false } };
    }
    const acc = entry.account;
    const base = { id: acc.id, label: acc.label, folders: [], missing: [], capped: 0, truncated: false, error: null, noFolders: acc.folders.length === 0, fetchedAt: null, fromCache: false };
    if (acc.folders.length === 0) return { acc, data: null, state: base };
    const cached = getCachedInbox(actor.userId, acc.id, acc.fingerprint);
    if (cached) return { acc, data: cached.value, state: { ...base, fetchedAt: cached.at, fromCache: true } };
    pending.push({ acc, index });
    return { acc, data: null, state: base };
  });

  if (pending.length > 0) {
    requireMailRate(actor, "mailFetch");
    // Parallel: Die Gesamtzeit ist die des langsamsten Postfachs (höchstens
    // IMAP_SESSION_DEADLINE_MS), nicht die Summe.
    const settled = await Promise.allSettled(pending.map((p) => fetchInbox(actor, p.acc, deps)));
    await Promise.all(
      settled.map(async (s, i) => {
        const { acc, index } = pending[i];
        if (s.status === "fulfilled") {
          setCachedInbox(actor.userId, acc.id, acc.fingerprint, s.value);
          results[index].data = s.value;
          results[index].state.fetchedAt = new Date();
          await recordMailState(acc.id, null);
        } else {
          const msg = isMailError(s.reason) || isAppError(s.reason) ? s.reason.message : "Abruf fehlgeschlagen.";
          results[index].state.error = msg;
          if (!(isMailError(s.reason) && s.reason.kind === "busy")) await recordMailState(acc.id, msg);
        }
      }),
    );
  }

  for (const r of results) {
    if (!r.data) continue;
    r.state.folders = r.data.folders.map((f) => ({ path: f.path, label: folderLabel(f.path, f.delimiter), total: f.total }));
    r.state.missing = r.data.missing;
    r.state.capped = r.data.capped;
    r.state.truncated = r.data.truncated;
  }

  const filterAccount = opts.account && results.some((r) => r.state.id === opts.account) ? opts.account : null;
  const filterFolder = filterAccount && opts.folder && results.find((r) => r.state.id === filterAccount)?.state.folders.some((f) => f.path === opts.folder) ? opts.folder : null;
  // Verläufe je Postfach (nie über Postfächer hinweg); ein Verlauf erscheint
  // im Ordner-Filter, sobald eine seiner Mails dort liegt.
  const all: Array<{ item: Entry; r: Result }> = [];
  let mailCount = 0;
  for (const r of results) {
    if (!r.data || (filterAccount && r.state.id !== filterAccount)) continue;
    for (const item of inboxEntries(r.state.id, r.data.items, threads)) {
      if (filterFolder && !item.folders.includes(filterFolder)) continue;
      all.push({ item, r });
      mailCount += item.count;
    }
  }
  all.sort((a, b) => (b.item.date?.getTime() ?? 0) - (a.item.date?.getTime() ?? 0));
  const pageCount = Math.max(1, Math.ceil(all.length / INBOX_PAGE_SIZE));
  const page = Math.min(pageCount, Math.max(1, Math.floor(opts.page ?? 1)));
  const slice = all.slice((page - 1) * INBOX_PAGE_SIZE, page * INBOX_PAGE_SIZE);

  // „übernommen“ je Postfach nachschlagen (immer frisch, nicht zwischengespeichert).
  const importsByAccount = new Map<string, Map<string, ImportedInfo[]>>();
  for (const r of results) {
    if (!r.acc) continue;
    const keys = slice.filter((s) => s.r === r).flatMap((s) => s.item.keys);
    if (keys.length) importsByAccount.set(r.acc.id, await importsFor(actor, r.acc.mailboxKey, keys));
  }
  return {
    accounts: results.map((r) => r.state),
    filterAccount,
    filterFolder,
    threads,
    total: all.length,
    mailCount,
    page,
    pageCount,
    items: slice.map(({ item, r }) => {
      const delimiterOf = new Map(r.data!.folders.map((f) => [f.path, f.delimiter]));
      const { keys, ...rest } = item;
      const state = importStateOf(keys, importsByAccount.get(r.state.id) ?? new Map());
      return {
        ...rest,
        accountId: r.state.id,
        accountLabel: r.state.label,
        imported: state.latest,
        importState: state.state,
        folderLabels: item.folders.map((p) => folderLabel(p, delimiterOf.get(p) ?? null)),
      };
    }),
  };
}

/** Adressen aus Von/An/Kopie, klein, ohne Doppelte, begrenzt (Betreff-Rückfall der Verlaufsbildung). */
function participantsOf(h: Pick<MailHeaderSummary, "from" | "to" | "cc">): string[] {
  const out: string[] = [];
  for (const a of [...h.from, ...h.to, ...h.cc]) {
    const addr = a.address.toLowerCase();
    if (addr && !out.includes(addr)) out.push(addr);
    if (out.length >= PARTICIPANTS_MAX) break;
  }
  return out;
}

async function fetchInbox(actor: Actor, acc: LoadedAccount, deps: MailDeps): Promise<CachedInbox> {
  return withImap(
    acc.creds,
    async (client) => {
      const list = await listFolders(client);
      const { paths, missing, capped } = expandFolders(acc.folders, list);
      const byKey = new Map<string, MailListItem>();
      const folders: CachedInbox["folders"] = [];
      let truncated = false;
      for (const path of paths) {
        const box = await openFolderReadOnly(client, path, list);
        folders.push({ path: box.path, delimiter: list.find((f) => f.path === box.path)?.delimiter ?? null, total: box.exists });
        if (box.exists < 1) continue;
        const start = Math.max(1, box.exists - INBOX_PER_FOLDER_MAX + 1);
        if (start > 1) truncated = true;
        const raw: Array<{ uid: number; size: number; internalDate: Date | null; headers: Buffer; threadId: string | null }> = [];
        // `threadId` nur, wenn der Server es anbietet (Gmail X-GM-THRID, OBJECTID) — imapflow fragt sonst nicht.
        for await (const msg of client.fetch(`${start}:${box.exists}`, { uid: true, size: true, internalDate: true, headers: HEADER_FIELDS, threadId: true })) {
          const internal = msg.internalDate instanceof Date ? msg.internalDate : msg.internalDate ? new Date(msg.internalDate) : null;
          const thrid = typeof msg.threadId === "string" && /^[\w.-]{1,100}$/.test(msg.threadId) ? msg.threadId : null;
          raw.push({ uid: msg.uid, size: msg.size ?? 0, internalDate: internal, headers: msg.headers ?? Buffer.alloc(0), threadId: thrid });
        }
        for (const r of raw) {
          let h: MailHeaderSummary;
          try {
            h = await parseMailHeaders(r.headers);
          } catch {
            h = EMPTY_HEADER_SUMMARY;
          }
          const messageKey = messageKeyOf(h.messageId, { folder: box.path, uidValidity: box.uidValidity, uid: r.uid });
          const seen = byKey.get(messageKey);
          if (seen) {
            if (!seen.folders.includes(box.path)) seen.folders.push(box.path);
            continue;
          }
          byKey.set(messageKey, {
            ref: mailRef(acc.id, box.path, box.uidValidity, r.uid),
            subject: h.subject,
            from: h.from,
            date: h.date ?? r.internalDate,
            size: r.size,
            hasAttachments: h.hasAttachments,
            messageKey,
            folders: [box.path],
            messageId: normalizeMessageId(h.messageId),
            inReplyTo: h.inReplyTo,
            references: h.references,
            participants: participantsOf(h),
            threadHint: r.threadId,
          });
        }
      }
      const items = [...byKey.values()].sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
      if (items.length > INBOX_TOTAL_MAX) truncated = true;
      return { items: items.slice(0, INBOX_TOTAL_MAX), folders, missing, capped, truncated };
    },
    { userId: actor.userId, ...deps },
  );
}

export type InboxMessage = {
  ref: string;
  accountId: string;
  accountLabel: string;
  uid: number;
  folder: string;
  folderLabel: string;
  size: number;
  messageKey: string;
  imported: ImportedInfo[];
} & ({ tooLarge: false; message: ParsedMailMessage } | { tooLarge: true; message: null; summary: MailHeaderSummary });

type FetchedSource = { folder: string; delimiter: string | null; uidValidity: string; size: number; source: Buffer | null; headers: Buffer | null };

/** Postfach aus der Kennung — nur ein eigenes (sonst „nicht gefunden“). */
async function accountOfRef(actor: Actor, ref: string): Promise<LoadedAccount> {
  const r = parseMailRef(ref);
  if (!r) throw new NotFoundError("Diese Mail gibt es nicht.");
  return loadMailAccount(actor, r.accountId);
}

async function fetchSource(actor: Actor, acc: LoadedAccount, ref: string, deps: MailDeps): Promise<FetchedSource & { uid: number }> {
  const r = parseMailRef(ref);
  if (!r || r.accountId !== acc.id) throw new NotFoundError("Diese Mail gibt es nicht.");
  requireMailRate(actor, "mailFetch");
  const got = await withImap(
    acc.creds,
    async (client): Promise<FetchedSource> => {
      const list = await listFolders(client);
      // Nur aus gewählten Ordnern (samt eingeschlossenen Unterordnern) — keine anderen.
      if (!expandFolders(acc.folders, list).paths.includes(r.folder)) throw new MailError("not_found", "Diese Mail liegt nicht in einem der gewählten Ordner.");
      const box = await openFolderReadOnly(client, r.folder, list);
      const delimiter = list.find((f) => f.path === box.path)?.delimiter ?? null;
      if (box.uidValidity !== r.uidValidity) throw new MailError("not_found", "Die Mail ist nicht mehr im Ordner (der Ordner wurde neu aufgebaut). Bitte die Liste aktualisieren.");
      const meta = await client.fetchOne(String(r.uid), { uid: true, size: true }, { uid: true });
      if (!meta) throw new MailError("not_found", "Die Mail ist nicht mehr im Ordner — vielleicht wurde sie verschoben oder gelöscht.");
      const size = meta.size ?? 0;
      if (size > MAIL_MAX_BYTES) {
        const h = await client.fetchOne(String(r.uid), { uid: true, headers: HEADER_FIELDS }, { uid: true });
        return { folder: box.path, delimiter, uidValidity: box.uidValidity, size, source: null, headers: h ? (h.headers ?? null) : null };
      }
      // BODY.PEEK[] (imapflow nutzt immer PEEK): setzt kein \Seen. Höchstens MAIL_MAX_BYTES.
      const full = await client.fetchOne(String(r.uid), { uid: true, source: { maxLength: MAIL_MAX_BYTES } }, { uid: true });
      if (!full || !full.source) throw new MailError("not_found", "Die Mail ist nicht mehr im Ordner — vielleicht wurde sie verschoben oder gelöscht.");
      return { folder: box.path, delimiter, uidValidity: box.uidValidity, size, source: full.source, headers: null };
    },
    { userId: actor.userId, ...deps },
  );
  return { ...got, uid: r.uid };
}

/** Eine Mail zum Ansehen (Kopfzeilen, Text, Anhänge mit Größe) — ohne Inhalte der Anhänge. */
export async function getInboxMessage(actor: Actor, ref: string, deps: MailDeps = {}): Promise<InboxMessage> {
  const acc = await accountOfRef(actor, ref);
  const got = await fetchSource(actor, acc, ref, deps);
  const base = { ref, accountId: acc.id, accountLabel: acc.label, uid: got.uid, folder: got.folder, folderLabel: folderLabel(got.folder, got.delimiter), size: got.size };
  if (!got.source) {
    const summary = got.headers ? await parseMailHeaders(got.headers) : EMPTY_HEADER_SUMMARY;
    const messageKey = messageKeyOf(summary.messageId, { folder: got.folder, uidValidity: got.uidValidity, uid: got.uid });
    const imported = (await importsFor(actor, acc.mailboxKey, [messageKey])).get(messageKey) ?? [];
    return { ...base, messageKey, imported, tooLarge: true, message: null, summary };
  }
  const message = await parseMailSource(got.source);
  const messageKey = messageKeyOf(message.messageId, { folder: got.folder, uidValidity: got.uidValidity, uid: got.uid });
  const imported = (await importsFor(actor, acc.mailboxKey, [messageKey])).get(messageKey) ?? [];
  return { ...base, messageKey, imported, tooLarge: false, message };
}

/** Für die Übernahme: die Mail samt Inhalten der Anhänge (nur im Speicher, nur für diesen Aufruf). */
export async function getInboxMessageWithContent(
  actor: Actor,
  ref: string,
  deps: MailDeps = {},
): Promise<{ acc: LoadedAccount; message: ParsedMailWithContent; messageKey: string; size: number }> {
  const acc = await accountOfRef(actor, ref);
  const got = await fetchSource(actor, acc, ref, deps);
  if (!got.source) throw new MailError("too_large", `Die Mail ist zu groß zum Übernehmen (höchstens ${Math.round(MAIL_MAX_BYTES / 1024 / 1024)} MB).`);
  const message = await parseMailSource(got.source, { withContent: true });
  const messageKey = messageKeyOf(message.messageId, { folder: got.folder, uidValidity: got.uidValidity, uid: got.uid });
  return { acc, message, messageKey, size: got.size };
}

// ---------------------------------------------------------------------------
// Verlauf: mehrere Mails EINES Postfachs (Kennung aus lib/mail/thread.ts)
// ---------------------------------------------------------------------------

/**
 * Zustand einer Mail im Verlauf: geladen; zu groß (über MAIL_MAX_BYTES);
 * nicht geladen (Anzahl/Bytes des Verlaufs ausgeschöpft — „alle laden“ bzw.
 * einzeln öffnen); nicht mehr im Ordner.
 */
export type ThreadMailState = "loaded" | "tooLarge" | "notLoaded" | "missing";

export type ThreadMail<M extends ParsedMailMessage = ParsedMailMessage> = {
  /** Kennung der einzelnen Mail (zum einzeln Öffnen). */
  ref: string;
  folder: string;
  folderLabel: string;
  size: number;
  messageKey: string;
  imported: ImportedInfo[];
  state: ThreadMailState;
  date: Date | null;
  from: MailAddress[];
  subject: string;
  message: M | null;
  /** Eigener Text der Mail ohne erkannten zitierten Vortext … */
  body: string;
  /** … und der Vortext (in der Anzeige eingeklappt); null = keiner erkannt. */
  quoted: string | null;
};

/** Anhang des Verlaufs ohne Dubletten; `mail` = Kennung der Mail, in der er zuerst vorkommt. */
export type ThreadAttachment = CollectedAttachment<string>;

export type InboxThread<M extends ParsedMailMessage = ParsedMailMessage> = {
  ref: string;
  accountId: string;
  accountLabel: string;
  /** Betreff der ersten Mail (bei mehreren ohne „Re:/AW:“). */
  subject: string;
  /** Beteiligte (Von/An/Kopie aller geladenen Mails), ohne Doppelte, begrenzt. */
  participants: MailAddress[];
  /** Chronologisch, älteste zuerst. */
  mails: ThreadMail<M>[];
  attachments: ThreadAttachment[];
  /** Anhänge, die wegen der Obergrenzen nicht gezeigt/übernommen werden können. */
  moreAttachments: number;
  importState: ImportState;
  /** Notizen, in die Mails dieses Verlaufs übernommen wurden (jüngste zuerst, ohne Doppelte). */
  imports: ImportedInfo[];
};

type RawThreadSource = {
  loc: MailLocation;
  delimiter: string | null;
  state: ThreadMailState;
  size: number;
  internalDate: Date | null;
  headers: Buffer | null;
  source: Buffer | null;
};

/**
 * Holt die Mails eines Verlaufs in EINER Sitzung (Frist wie immer): erst
 * Größe, Datum und Kopfzeilen aller Mails, dann vollständig die neuesten,
 * solange `fullMax` und THREAD_BYTES_MAX reichen. Nur gewählte Ordner; eine
 * nicht (mehr) vorhandene Mail wird vermerkt, nicht verschwiegen.
 */
async function fetchThreadSources(actor: Actor, acc: LoadedAccount, locs: MailLocation[], fullMax: number, deps: MailDeps): Promise<RawThreadSource[]> {
  requireMailRate(actor, "mailFetch");
  return withImap(
    acc.creds,
    async (client) => {
      const list = await listFolders(client);
      const allowed = expandFolders(acc.folders, list).paths;
      const byFolder = new Map<string, MailLocation[]>();
      for (const l of locs) {
        if (!allowed.includes(l.folder)) throw new MailError("not_found", "Diese Mail liegt nicht in einem der gewählten Ordner.");
        byFolder.set(l.folder, [...(byFolder.get(l.folder) ?? []), l]);
      }
      const out: RawThreadSource[] = [];
      const delimiterOf = (path: string) => list.find((f) => f.path === path)?.delimiter ?? null;
      for (const [folder, group] of byFolder) {
        const box = await openFolderReadOnly(client, folder, list);
        const valid = group.filter((l) => l.uidValidity === box.uidValidity);
        const found = new Map<number, { size: number; internalDate: Date | null; headers: Buffer | null }>();
        if (valid.length) {
          for await (const msg of client.fetch(valid.map((l) => l.uid).join(","), { uid: true, size: true, internalDate: true, headers: HEADER_FIELDS }, { uid: true })) {
            const internal = msg.internalDate instanceof Date ? msg.internalDate : msg.internalDate ? new Date(msg.internalDate) : null;
            found.set(msg.uid, { size: msg.size ?? 0, internalDate: internal, headers: msg.headers ?? null });
          }
        }
        for (const l of group) {
          const f = l.uidValidity === box.uidValidity ? found.get(l.uid) : undefined;
          out.push({ loc: l, delimiter: delimiterOf(box.path), state: f ? "notLoaded" : "missing", size: f?.size ?? 0, internalDate: f?.internalDate ?? null, headers: f?.headers ?? null, source: null });
        }
      }
      // Neueste zuerst vollständig laden, solange Anzahl und Bytes reichen.
      const newestFirst = out.filter((s) => s.state !== "missing").sort((a, b) => (b.internalDate?.getTime() ?? 0) - (a.internalDate?.getTime() ?? 0));
      let bytes = 0;
      let count = 0;
      const toLoad = new Map<string, RawThreadSource[]>();
      for (const s of newestFirst) {
        if (s.size > MAIL_MAX_BYTES) {
          s.state = "tooLarge";
          continue;
        }
        if (count >= fullMax || bytes + s.size > THREAD_BYTES_MAX) continue;
        count++;
        bytes += s.size;
        toLoad.set(s.loc.folder, [...(toLoad.get(s.loc.folder) ?? []), s]);
      }
      for (const [folder, group] of toLoad) {
        await openFolderReadOnly(client, folder, list);
        for (const s of group) {
          // BODY.PEEK[] (imapflow nutzt immer PEEK): setzt kein \Seen. Höchstens MAIL_MAX_BYTES.
          const full = await client.fetchOne(String(s.loc.uid), { uid: true, source: { maxLength: MAIL_MAX_BYTES } }, { uid: true });
          if (full && full.source) {
            s.source = full.source;
            s.state = "loaded";
          } else s.state = "missing";
        }
      }
      return out;
    },
    { userId: actor.userId, ...deps },
  );
}

const PARTICIPANTS_SHOWN = 12;

async function loadThread<M extends ParsedMailMessage>(
  actor: Actor,
  ref: string,
  deps: MailDeps,
  fullMax: (total: number) => number,
  parse: (source: Buffer) => Promise<M>,
): Promise<{ acc: LoadedAccount; thread: InboxThread<M> }> {
  const parsed = parseThreadRef(ref);
  if (!parsed) throw new NotFoundError("Diese Mail gibt es nicht.");
  const acc = await loadMailAccount(actor, parsed.accountId);
  const raw = await fetchThreadSources(actor, acc, parsed.mails, fullMax(parsed.mails.length), deps);
  if (raw.every((s) => s.state === "missing")) {
    throw new MailError(
      "not_found",
      raw.length === 1
        ? "Die Mail ist nicht mehr im Ordner — vielleicht wurde sie verschoben oder gelöscht."
        : "Die Mails dieses Verlaufs liegen nicht mehr in den Ordnern. Bitte die Liste aktualisieren.",
    );
  }
  const mails: ThreadMail<M>[] = [];
  for (const s of raw) {
    let summary: MailHeaderSummary = EMPTY_HEADER_SUMMARY;
    if (s.headers) summary = await parseMailHeaders(s.headers).catch(() => EMPTY_HEADER_SUMMARY);
    const message = s.state === "loaded" && s.source ? await parse(s.source) : null;
    const { folder, uidValidity, uid } = s.loc;
    mails.push({
      ref: mailRef(acc.id, folder, uidValidity, uid),
      folder,
      folderLabel: folderLabel(folder, s.delimiter),
      size: s.size,
      messageKey: messageKeyOf(message?.messageId ?? summary.messageId, { folder, uidValidity, uid }),
      imported: [],
      state: s.state,
      date: message?.date ?? summary.date ?? s.internalDate,
      from: message?.from ?? summary.from,
      subject: message?.subject ?? summary.subject,
      message,
      body: message?.text ?? "",
      quoted: null,
    });
  }
  mails.sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0));
  for (const m of mails) {
    if (!m.message?.text) continue;
    const split = splitQuotedText(m.message.text);
    m.body = split.body;
    m.quoted = split.quoted;
  }

  const present = mails.filter((m) => m.state !== "missing");
  const imports = await importsFor(actor, acc.mailboxKey, present.map((m) => m.messageKey));
  for (const m of present) m.imported = imports.get(m.messageKey) ?? [];
  const state = importStateOf(present.map((m) => m.messageKey), imports);
  const notes = new Map<string, ImportedInfo>();
  for (const list of imports.values()) for (const i of list) if (!notes.has(i.noteId) || notes.get(i.noteId)!.createdAt < i.createdAt) notes.set(i.noteId, i);

  const loaded = mails.filter((m): m is ThreadMail<M> & { message: M } => m.message !== null);
  const collected = collectThreadAttachments(
    loaded.map((m) => ({ mail: m.ref, attachments: m.message.attachments })),
    THREAD_ATTACHMENTS_MAX,
  );

  const participants: MailAddress[] = [];
  for (const m of mails) {
    for (const a of [...m.from, ...(m.message?.to ?? []), ...(m.message?.cc ?? [])]) {
      const key = (a.address || a.name).toLowerCase();
      if (key && !participants.some((p) => (p.address || p.name).toLowerCase() === key)) participants.push(a);
    }
  }
  const first = mails.find((m) => m.subject) ?? mails[0];
  return {
    acc,
    thread: {
      ref,
      accountId: acc.id,
      accountLabel: acc.label,
      subject: mails.length > 1 ? displaySubject(first.subject) : first.subject,
      participants: participants.slice(0, PARTICIPANTS_SHOWN),
      mails,
      attachments: collected.list,
      moreAttachments: collected.more + loaded.reduce((n, m) => n + m.message.moreAttachments, 0),
      importState: state.state,
      imports: [...notes.values()].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    },
  };
}

/**
 * Einen Verlauf (oder eine einzelne Mail — dieselbe Kennung) zum Ansehen:
 * die neuesten THREAD_VIEW_FULL Mails vollständig, mit `all` alle (stets
 * innerhalb THREAD_BYTES_MAX und der Frist der Sitzung). Ohne Inhalte der Anhänge.
 */
export async function getInboxThread(actor: Actor, ref: string, opts: { all?: boolean } = {}, deps: MailDeps = {}): Promise<InboxThread> {
  return (await loadThread(actor, ref, deps, (n) => (opts.all ? n : THREAD_VIEW_FULL), (s) => parseMailSource(s))).thread;
}

/** Für die Übernahme: alle Mails des Verlaufs samt Inhalten der Anhänge (nur im Speicher, nur für diesen Aufruf). */
export async function getInboxThreadWithContent(actor: Actor, ref: string, deps: MailDeps = {}): Promise<{ acc: LoadedAccount; thread: InboxThread<ParsedMailWithContent> }> {
  return loadThread(actor, ref, deps, (n) => n, (s) => parseMailSource(s, { withContent: true }));
}
