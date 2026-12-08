/**
 * Verbindungen zu den eigenen IMAP-Postfächern (je Nutzer bis zu
 * MAIL_ACCOUNTS_MAX) und die Wahl der Ordner bzw. Gmail-Labels je Postfach.
 *
 * - Nur die Web-Sitzung (`canUseMailInbox`) und nur bei eingeschaltetem
 *   Posteingang. Jede Abfrage filtert auf `userId` des Akteurs — eine fremde
 *   Postfach-Id ergibt „nicht gefunden“, auch für Admins.
 * - Gespeichert wird erst nach erfolgreicher Anmeldung.
 * - Das Passwort liegt nur verschlüsselt in der Datenbank (secret-box, Zweck
 *   `mail.imap`), verlässt den Server nur zum IMAP-Server und taucht in keiner
 *   Antwort, keinem Log und keinem AuditLog-Eintrag auf.
 * - Ein leeres Passwortfeld behält das gespeicherte — aber nur beim selben
 *   Postfach mit gleichem Server, Port und Benutzernamen. Sonst könnte jemand
 *   mit Zugriff auf die Sitzung das gespeicherte Passwort an einen eigenen
 *   Server schicken.
 * - Dasselbe Postfach (Host + Benutzer = `mailboxKey`) gibt es je Nutzer nur
 *   einmal; daran hängt auch die Erkennung schon übernommener Mails.
 * - Ordner: nur aus der Liste des Servers wählbar (höchstens
 *   MAIL_FOLDERS_MAX je Postfach), `\Noselect` nicht.
 */
import { z } from "zod";

import { canUseMailInbox, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { openSecret, sealSecret } from "@/lib/crypto/secret-box";
import { AccessDeniedError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { checkRate, type RateBucket } from "@/lib/rate-limit";

import { clearMailCache } from "./cache";
import { isMailError, MailError } from "./errors";
import { findFolder, folderSpecSchema, MAIL_FOLDERS_MAX, parseFolderSpecs, type FolderSpec, type ServerFolder } from "./folders";
import { listFolders, withImap, type ImapCredentials, type WithImapOptions } from "./imap";
import { isMailInboxEnabled } from "./settings";
import { DEFAULT_IMAP_PORT, normalizeImapHost, tlsModeFor } from "./target";
import { cleanHeader, mailboxKeyOf } from "./text";

export const MAIL_PASSWORD_PURPOSE = "mail.imap";
/** Vorauswahl beim ersten Verbinden, falls es den Ordner gibt. */
export const DEFAULT_MAIL_FOLDER = "Brain";
/** Höchstens so viele Postfächer je Nutzer. */
export const MAIL_ACCOUNTS_MAX = 5;
export const MAIL_LABEL_MAX = 60;

/** Nur für Tests: DNS ersetzen bzw. Test-Ausnahme vorgeben. */
export type MailDeps = Pick<WithImapOptions, "lookup" | "override" | "deadlineMs">;

const accountId = z.string().trim().min(1).max(100).regex(/^[a-z0-9]+$/i, "Ungültiges Postfach.");

export const mailAccountInput = z.object({
  /** Fehlt = neues Postfach. */
  id: accountId.optional(),
  label: z.string().trim().max(MAIL_LABEL_MAX, `Bezeichnung ist zu lang (höchstens ${MAIL_LABEL_MAX} Zeichen).`).default(""),
  host: z.string().trim().min(1, "Bitte den IMAP-Server angeben.").max(253, "Servername ist zu lang."),
  port: z.coerce.number().int("Ungültiger Port.").min(1, "Ungültiger Port.").max(65535, "Ungültiger Port.").default(DEFAULT_IMAP_PORT),
  username: z.string().trim().min(1, "Bitte den Benutzernamen angeben.").max(320, "Benutzername ist zu lang."),
  password: z.string().max(1000, "Passwort ist zu lang.").default(""),
});
export type MailAccountInput = z.input<typeof mailAccountInput>;

/** Was die Oberfläche von einem Postfach sieht — nie das Passwort. */
export type MailAccountView = {
  id: string;
  label: string;
  host: string;
  port: number;
  username: string;
  folders: FolderSpec[];
  lastCheckedAt: Date | null;
  lastError: string | null;
  updatedAt: Date;
};

/** Posteingang nutzbar? Sonst 403 (API-Key) bzw. 404 (ausgeschaltet — für Nutzer unsichtbar). */
export async function requireMailInbox(actor: Actor): Promise<void> {
  if (!canUseMailInbox(actor)) throw new AccessDeniedError("Der Posteingang ist nur in der Web-Oberfläche verfügbar.");
  if (!(await isMailInboxEnabled())) throw new NotFoundError("Der Posteingang ist auf dieser Instanz nicht eingeschaltet.");
}

/** Begrenzung je Nutzer; über der Grenze eine verständliche Meldung statt einer Verbindung. */
export function requireMailRate(actor: Actor, bucket: Extract<RateBucket, "mailCheck" | "mailFetch">): void {
  const r = checkRate(bucket, actor.userId);
  if (!r.ok) throw new MailError("busy", `Zu viele Abrufe des Postfachs. Bitte in ${r.retryAfter} s erneut versuchen.`);
}

type Row = {
  id: string;
  label: string;
  host: string;
  port: number;
  username: string;
  folders: unknown;
  lastCheckedAt: Date | null;
  lastError: string | null;
  updatedAt: Date;
};

function view(a: Row): MailAccountView {
  return {
    id: a.id,
    label: a.label || a.username || a.host,
    host: a.host,
    port: a.port,
    username: a.username,
    folders: parseFolderSpecs(a.folders),
    lastCheckedAt: a.lastCheckedAt,
    lastError: a.lastError,
    updatedAt: a.updatedAt,
  };
}

/** Alle eigenen Postfächer (älteste zuerst). */
export async function listMailAccounts(actor: Actor): Promise<MailAccountView[]> {
  await requireMailInbox(actor);
  const rows = await prisma.mailAccount.findMany({ where: { userId: actor.userId }, orderBy: { createdAt: "asc" } });
  return rows.map(view);
}

/** Ein eigenes Postfach; fremde oder unbekannte Ids → NotFoundError. */
export async function getMailAccount(actor: Actor, id: string): Promise<MailAccountView> {
  await requireMailInbox(actor);
  const a = await prisma.mailAccount.findFirst({ where: { id: accountId.parse(id), userId: actor.userId } });
  if (!a) throw new NotFoundError("Dieses Postfach gibt es nicht.");
  return view(a);
}

/** Ist der Posteingang für diesen Akteur sichtbar und verbunden? (Navigation; wirft nie.) */
export async function mailInboxNavState(actor: Actor): Promise<{ enabled: boolean; connected: boolean }> {
  if (!canUseMailInbox(actor)) return { enabled: false, connected: false };
  try {
    if (!(await isMailInboxEnabled())) return { enabled: false, connected: false };
    const n = await prisma.mailAccount.count({ where: { userId: actor.userId } });
    return { enabled: true, connected: n > 0 };
  } catch {
    return { enabled: false, connected: false };
  }
}

export type LoadedAccount = { id: string; label: string; folders: FolderSpec[]; mailboxKey: string; fingerprint: string; creds: ImapCredentials };

const UNREADABLE = "Das gespeicherte Passwort lässt sich nicht mehr lesen. Bitte unter Einstellungen → Posteingang neu eingeben.";

/**
 * Stand einer Verbindung für den Zwischenspeicher der Liste. Nicht
 * `updatedAt`: das ändert sich bei jedem vermerkten Abruf (recordMailState).
 * Auch genutzt, um ohne Passwort nur den Zwischenspeicher zu lesen
 * (`cachedPendingMail`).
 */
export function accountFingerprint(a: { id: string; mailboxKey: string; port: number; folders: unknown }): string {
  return `${a.id}:${a.mailboxKey}:${a.port}:${JSON.stringify(a.folders)}`;
}

function loaded(a: Row & { passwordEnc: string; mailboxKey: string }): LoadedAccount {
  let password: string;
  try {
    password = openSecret(a.passwordEnc, MAIL_PASSWORD_PURPOSE);
  } catch {
    // AUTH_SECRET geändert o. Ä.: Das Passwort ist nicht mehr lesbar.
    throw new ValidationError(UNREADABLE);
  }
  return {
    id: a.id,
    label: a.label || a.username || a.host,
    folders: parseFolderSpecs(a.folders),
    mailboxKey: a.mailboxKey,
    fingerprint: accountFingerprint(a),
    creds: { host: a.host, port: a.port, username: a.username, password },
  };
}

/** Zugangsdaten EINES eigenen Postfachs (entschlüsselt, nur serverseitig). */
export async function loadMailAccount(actor: Actor, id: string): Promise<LoadedAccount> {
  await requireMailInbox(actor);
  const a = await prisma.mailAccount.findFirst({ where: { id: accountId.parse(id), userId: actor.userId } });
  if (!a) throw new NotFoundError("Dieses Postfach gibt es nicht.");
  return loaded(a);
}

/** Alle eigenen Postfächer zum Abruf; ein unlesbares Passwort trifft nur sein Postfach. */
export async function loadMailAccounts(actor: Actor): Promise<Array<{ account: LoadedAccount } | { id: string; label: string; error: string }>> {
  await requireMailInbox(actor);
  const rows = await prisma.mailAccount.findMany({ where: { userId: actor.userId }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => {
    try {
      return { account: loaded(r) };
    } catch {
      return { id: r.id, label: r.label || r.username || r.host, error: UNREADABLE };
    }
  });
}

/** Ergebnis der letzten Prüfung bzw. des letzten Abrufs merken (nur fester Fehlertext). */
export async function recordMailState(id: string, error: string | null): Promise<void> {
  await prisma.mailAccount.updateMany({ where: { id }, data: { lastCheckedAt: new Date(), lastError: error ? error.slice(0, 300) : null } }).catch(() => undefined);
}

export type MailCheckResult = { folders: ServerFolder[] };

async function probe(actor: Actor, creds: ImapCredentials, deps: MailDeps): Promise<MailCheckResult> {
  return { folders: await withImap(creds, (client) => listFolders(client), { userId: actor.userId, ...deps }) };
}

/**
 * „Prüfen und speichern“ für ein neues oder vorhandenes Postfach: meldet sich
 * an, liest die Ordnerliste und speichert erst danach (Passwort
 * verschlüsselt). Beim ersten Verbinden ist „Brain“ vorgewählt, falls es den
 * Ordner gibt. Wirft `MailError` mit konkreter Art (`auth`, `tls`, …).
 */
export async function saveMailAccount(actor: Actor, raw: MailAccountInput, deps: MailDeps = {}): Promise<{ account: MailAccountView; check: MailCheckResult }> {
  await requireMailInbox(actor);
  const input = mailAccountInput.parse(raw);
  const host = normalizeImapHost(input.host);
  if (!tlsModeFor(host, input.port, deps.override)) throw new MailError("blocked", "Nur die IMAP-Ports 993 (TLS) und 143 (STARTTLS) sind erlaubt.");
  const existing = input.id ? await prisma.mailAccount.findFirst({ where: { id: input.id, userId: actor.userId } }) : null;
  if (input.id && !existing) throw new NotFoundError("Dieses Postfach gibt es nicht.");
  const mailboxKey = mailboxKeyOf(host, input.username);
  const other = await prisma.mailAccount.findFirst({ where: { userId: actor.userId, mailboxKey, ...(existing ? { id: { not: existing.id } } : {}) }, select: { id: true } });
  if (other) throw new ConflictError("Dieses Postfach (gleicher Server und Benutzer) ist schon verbunden.");
  if (!existing && (await prisma.mailAccount.count({ where: { userId: actor.userId } })) >= MAIL_ACCOUNTS_MAX) {
    throw new ValidationError(`Höchstens ${MAIL_ACCOUNTS_MAX} Postfächer je Person.`);
  }
  let password = input.password;
  const sameMailbox = Boolean(existing && existing.host === host && existing.port === input.port && existing.username === input.username);
  if (!password) {
    if (!existing || !sameMailbox) throw new ValidationError("Bitte das Passwort angeben (bei neuem Postfach, Server, Port oder Benutzernamen immer).");
    try {
      password = openSecret(existing.passwordEnc, MAIL_PASSWORD_PURPOSE);
    } catch {
      throw new ValidationError("Das gespeicherte Passwort lässt sich nicht mehr lesen. Bitte neu eingeben.");
    }
  }
  requireMailRate(actor, "mailCheck");
  const creds: ImapCredentials = { host, port: input.port, username: input.username, password };
  const check = await probe(actor, creds, deps);
  // Gewählte Ordner bleiben beim selben Postfach; sonst Vorauswahl „Brain“, falls vorhanden.
  let folders: FolderSpec[] = existing && existing.mailboxKey === mailboxKey ? parseFolderSpecs(existing.folders) : [];
  if (folders.length === 0) {
    const brain = findFolder(check.folders, DEFAULT_MAIL_FOLDER);
    if (brain?.selectable) folders = [{ path: brain.path, delimiter: brain.delimiter, subfolders: false }];
  }
  const data = {
    label: cleanHeader(input.label, MAIL_LABEL_MAX) || cleanHeader(input.username, MAIL_LABEL_MAX) || host,
    host,
    port: input.port,
    username: input.username,
    passwordEnc: sealSecret(password, MAIL_PASSWORD_PURPOSE),
    folders,
    mailboxKey,
    lastCheckedAt: new Date(),
    lastError: null,
  };
  const saved = await prisma.$transaction(async (tx) => {
    const row = existing ? await tx.mailAccount.update({ where: { id: existing.id }, data }) : await tx.mailAccount.create({ data: { userId: actor.userId, ...data } });
    // Ohne Benutzername und Passwort: Wer Zugriff auf das AuditLog hat, soll das Postfach nicht kennen.
    await audit({ actor, action: existing ? "mail.update" : "mail.connect", entityType: "MailAccount", entityId: row.id, details: { host, port: input.port } }, tx);
    return row;
  });
  clearMailCache(actor.userId, saved.id);
  return { account: view(saved), check };
}

/** „Verbindung prüfen“ mit den gespeicherten Angaben; Ergebnis wird am Postfach vermerkt. */
export async function checkMailAccount(actor: Actor, id: string, deps: MailDeps = {}): Promise<MailCheckResult> {
  const acc = await loadMailAccount(actor, id);
  requireMailRate(actor, "mailCheck");
  try {
    const check = await probe(actor, acc.creds, deps);
    await recordMailState(acc.id, null);
    return check;
  } catch (err) {
    if (isMailError(err) && err.kind !== "busy") await recordMailState(acc.id, err.message);
    throw err;
  }
}

/** Ordnerliste eines eigenen Postfachs für die Auswahl (live, begrenzt über `mailFetch`). */
export async function listMailFolders(actor: Actor, id: string, deps: MailDeps = {}): Promise<ServerFolder[]> {
  const acc = await loadMailAccount(actor, id);
  requireMailRate(actor, "mailFetch");
  return withImap(acc.creds, (client) => listFolders(client), { userId: actor.userId, ...deps });
}

export const mailFoldersInput = z.array(folderSpecSchema.pick({ path: true, subfolders: true })).max(MAIL_FOLDERS_MAX, `Höchstens ${MAIL_FOLDERS_MAX} Ordner.`);

/**
 * Ordner eines Postfachs wählen: jeder muss in der aktuellen Liste des
 * Servers stehen und wählbar sein (`\Noselect` wie `[Gmail]` nicht). Das
 * Trennzeichen kommt vom Server.
 */
export async function setMailFolders(actor: Actor, id: string, raw: z.input<typeof mailFoldersInput>, deps: MailDeps = {}): Promise<FolderSpec[]> {
  const input = mailFoldersInput.parse(raw);
  const list = await listMailFolders(actor, id, deps);
  const specs: FolderSpec[] = [];
  for (const f of input) {
    if (specs.some((s) => s.path === f.path)) continue;
    const found = findFolder(list, f.path);
    if (!found) throw new ValidationError(`Den Ordner „${f.path.slice(0, 120)}“ gibt es im Postfach nicht (mehr).`);
    if (!found.selectable) throw new ValidationError(`„${f.path.slice(0, 120)}“ ist kein Ordner mit Mails (z. B. ein Systemordner) und nicht wählbar.`);
    specs.push({ path: found.path, delimiter: found.delimiter, subfolders: f.subfolders });
  }
  const row = await prisma.$transaction(async (tx) => {
    const r = await tx.mailAccount.update({ where: { id: accountId.parse(id), userId: actor.userId }, data: { folders: specs } });
    await audit({ actor, action: "mail.folders", entityType: "MailAccount", entityId: r.id, details: { count: specs.length } }, tx);
    return r;
  });
  clearMailCache(actor.userId, row.id);
  return parseFolderSpecs(row.folders);
}

/**
 * „Entfernen“ eines Postfachs: löscht seine Zugangsdaten und seinen
 * Zwischenspeicher; die anderen Postfächer bleiben unberührt. Die Zuordnungen
 * „übernommen → Notiz“ bleiben (nur Prüfwerte) — verbindet die Person dasselbe
 * Postfach wieder, erkennt die App Übernommenes weiterhin. Geht auch bei
 * ausgeschaltetem Posteingang (eigene Daten entfernen).
 */
export async function removeMailAccount(actor: Actor, id: string): Promise<boolean> {
  if (!canUseMailInbox(actor)) throw new AccessDeniedError();
  const removed = await prisma.$transaction(async (tx) => {
    const row = await tx.mailAccount.findFirst({ where: { id: accountId.parse(id), userId: actor.userId }, select: { id: true } });
    if (!row) return false;
    await tx.mailAccount.delete({ where: { id: row.id } });
    await audit({ actor, action: "mail.disconnect", entityType: "MailAccount", entityId: row.id }, tx);
    return true;
  });
  clearMailCache(actor.userId, id);
  return removed;
}
