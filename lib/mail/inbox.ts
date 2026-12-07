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

import { accountFingerprint, loadMailAccount, loadMailAccounts, recordMailState, requireMailRate, type LoadedAccount, type MailDeps } from "./account";
import { clearMailCache, getCachedInbox, setCachedInbox, type CachedInbox, type MailListItem } from "./cache";
import { isMailError, MailError } from "./errors";
import { expandFolders, folderLabel, mailRef, parseMailRef } from "./folders";
import { listFolders, MAIL_MAX_BYTES, openFolderReadOnly, withImap } from "./imap";
import { parseMailHeaders, parseMailSource, type MailHeaderSummary, type ParsedMailMessage, type ParsedMailWithContent } from "./parse";
import { messageKeyOf } from "./text";

export const INBOX_PAGE_SIZE = 25;
/** Je Ordner werden höchstens so viele (die neuesten) Mails geholt. */
export const INBOX_PER_FOLDER_MAX = 100;
/** Insgesamt höchstens so viele Mails in der Liste. */
export const INBOX_TOTAL_MAX = 500;

const HEADER_FIELDS = ["from", "subject", "date", "message-id", "content-type"];

export { mailRef, parseMailRef };

export type ImportedInfo = { noteId: string; createdAt: Date };

export type InboxItem = MailListItem & { accountId: string; accountLabel: string; imported: ImportedInfo | null; folderLabels: string[] };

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
  total: number;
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
  for (const a of accounts) {
    const cached = getCachedInbox(actor.userId, a.id, accountFingerprint(a));
    if (!cached) continue;
    found = true;
    const imports = await importsFor(actor, a.mailboxKey, cached.value.items.map((i) => i.messageKey));
    count += cached.value.items.filter((i) => !imports.has(i.messageKey)).length;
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
  opts: { page?: number; refresh?: boolean; account?: string | null; folder?: string | null } = {},
  deps: MailDeps = {},
): Promise<InboxPage> {
  const loadedList = await loadMailAccounts(actor);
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
  const all: Array<{ item: MailListItem; r: Result }> = [];
  for (const r of results) {
    if (!r.data || (filterAccount && r.state.id !== filterAccount)) continue;
    for (const item of r.data.items) if (!filterFolder || item.folders.includes(filterFolder)) all.push({ item, r });
  }
  all.sort((a, b) => (b.item.date?.getTime() ?? 0) - (a.item.date?.getTime() ?? 0));
  const pageCount = Math.max(1, Math.ceil(all.length / INBOX_PAGE_SIZE));
  const page = Math.min(pageCount, Math.max(1, Math.floor(opts.page ?? 1)));
  const slice = all.slice((page - 1) * INBOX_PAGE_SIZE, page * INBOX_PAGE_SIZE);

  // „übernommen“ je Postfach nachschlagen (immer frisch, nicht zwischengespeichert).
  const importsByAccount = new Map<string, Map<string, ImportedInfo[]>>();
  for (const r of results) {
    if (!r.acc) continue;
    const keys = slice.filter((s) => s.r === r).map((s) => s.item.messageKey);
    if (keys.length) importsByAccount.set(r.acc.id, await importsFor(actor, r.acc.mailboxKey, keys));
  }
  return {
    accounts: results.map((r) => r.state),
    filterAccount,
    filterFolder,
    total: all.length,
    page,
    pageCount,
    items: slice.map(({ item, r }) => {
      const delimiterOf = new Map(r.data!.folders.map((f) => [f.path, f.delimiter]));
      return {
        ...item,
        accountId: r.state.id,
        accountLabel: r.state.label,
        imported: importsByAccount.get(r.state.id)?.get(item.messageKey)?.[0] ?? null,
        folderLabels: item.folders.map((p) => folderLabel(p, delimiterOf.get(p) ?? null)),
      };
    }),
  };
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
        const raw: Array<{ uid: number; size: number; internalDate: Date | null; headers: Buffer }> = [];
        for await (const msg of client.fetch(`${start}:${box.exists}`, { uid: true, size: true, internalDate: true, headers: HEADER_FIELDS })) {
          const internal = msg.internalDate instanceof Date ? msg.internalDate : msg.internalDate ? new Date(msg.internalDate) : null;
          raw.push({ uid: msg.uid, size: msg.size ?? 0, internalDate: internal, headers: msg.headers ?? Buffer.alloc(0) });
        }
        for (const r of raw) {
          let h: MailHeaderSummary;
          try {
            h = await parseMailHeaders(r.headers);
          } catch {
            h = { messageId: null, subject: "", from: [], date: null, hasAttachments: false };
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
    const summary = got.headers ? await parseMailHeaders(got.headers) : { messageId: null, subject: "", from: [], date: null, hasAttachments: false };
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
