/**
 * Verbindung zum eigenen IMAP-Postfach (je Nutzer höchstens eine) und die
 * Wahl der Ordner bzw. Gmail-Labels.
 *
 * - Nur die Web-Sitzung (`canUseMailInbox`) und nur bei eingeschaltetem
 *   Posteingang; jede Funktion liest ausschließlich das Konto des Akteurs —
 *   es gibt keinen Weg, ein fremdes Postfach anzusprechen (auch nicht als Admin).
 * - Gespeichert wird erst nach erfolgreicher Anmeldung.
 * - Das Passwort liegt nur verschlüsselt in der Datenbank (secret-box, Zweck
 *   `mail.imap`), verlässt den Server nur zum IMAP-Server und taucht in keiner
 *   Antwort, keinem Log und keinem AuditLog-Eintrag auf.
 * - Ein leeres Passwortfeld behält das gespeicherte — aber nur, wenn Server,
 *   Port und Benutzername gleich bleiben. Sonst könnte jemand mit Zugriff auf
 *   die Sitzung das gespeicherte Passwort an einen eigenen Server schicken.
 * - Ordner: nur aus der Liste des Servers wählbar (höchstens
 *   MAIL_FOLDERS_MAX), `\Noselect` nicht.
 */
import { z } from "zod";

import { canUseMailInbox, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { openSecret, sealSecret } from "@/lib/crypto/secret-box";
import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { checkRate, type RateBucket } from "@/lib/rate-limit";

import { clearMailCache } from "./cache";
import { MailError } from "./errors";
import { findFolder, folderSpecSchema, MAIL_FOLDERS_MAX, parseFolderSpecs, type FolderSpec, type ServerFolder } from "./folders";
import { listFolders, withImap, type ImapCredentials, type WithImapOptions } from "./imap";
import { isMailInboxEnabled } from "./settings";
import { DEFAULT_IMAP_PORT, normalizeImapHost, tlsModeFor } from "./target";
import { mailboxKeyOf } from "./text";

export const MAIL_PASSWORD_PURPOSE = "mail.imap";
/** Vorauswahl beim ersten Verbinden, falls es den Ordner gibt. */
export const DEFAULT_MAIL_FOLDER = "Brain";

/** Nur für Tests: DNS ersetzen bzw. Test-Ausnahme vorgeben. */
export type MailDeps = Pick<WithImapOptions, "lookup" | "override" | "deadlineMs">;

export const mailAccountInput = z.object({
  host: z.string().trim().min(1, "Bitte den IMAP-Server angeben.").max(253, "Servername ist zu lang."),
  port: z.coerce.number().int("Ungültiger Port.").min(1, "Ungültiger Port.").max(65535, "Ungültiger Port.").default(DEFAULT_IMAP_PORT),
  username: z.string().trim().min(1, "Bitte den Benutzernamen angeben.").max(320, "Benutzername ist zu lang."),
  password: z.string().max(1000, "Passwort ist zu lang.").default(""),
});
export type MailAccountInput = z.input<typeof mailAccountInput>;

/** Was die Oberfläche von der Verbindung sieht — nie das Passwort. */
export type MailAccountView = { host: string; port: number; username: string; folders: FolderSpec[]; lastCheckedAt: Date | null; updatedAt: Date };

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

type Row = { host: string; port: number; username: string; folders: unknown; lastCheckedAt: Date | null; updatedAt: Date };

function view(a: Row): MailAccountView {
  return { host: a.host, port: a.port, username: a.username, folders: parseFolderSpecs(a.folders), lastCheckedAt: a.lastCheckedAt, updatedAt: a.updatedAt };
}

export async function getMailAccount(actor: Actor): Promise<MailAccountView | null> {
  await requireMailInbox(actor);
  const a = await prisma.mailAccount.findUnique({ where: { userId: actor.userId } });
  return a ? view(a) : null;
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

export type LoadedAccount = { id: string; folders: FolderSpec[]; mailboxKey: string; fingerprint: string; creds: ImapCredentials };

/** Zugangsdaten des EIGENEN Kontos (entschlüsselt, nur serverseitig). */
export async function loadMailAccount(actor: Actor): Promise<LoadedAccount> {
  await requireMailInbox(actor);
  const a = await prisma.mailAccount.findUnique({ where: { userId: actor.userId } });
  if (!a) throw new NotFoundError("Es ist noch kein Postfach verbunden (Einstellungen → Posteingang).");
  let password: string;
  try {
    password = openSecret(a.passwordEnc, MAIL_PASSWORD_PURPOSE);
  } catch {
    // AUTH_SECRET geändert o. Ä.: Das Passwort ist nicht mehr lesbar.
    throw new ValidationError("Das gespeicherte Passwort lässt sich nicht mehr lesen. Bitte unter Einstellungen → Posteingang neu eingeben.");
  }
  return {
    id: a.id,
    folders: parseFolderSpecs(a.folders),
    mailboxKey: a.mailboxKey,
    fingerprint: `${a.id}:${a.updatedAt.getTime()}`,
    creds: { host: a.host, port: a.port, username: a.username, password },
  };
}

export type MailCheckResult = { folders: ServerFolder[] };

async function probe(actor: Actor, creds: ImapCredentials, deps: MailDeps): Promise<MailCheckResult> {
  return { folders: await withImap(creds, (client) => listFolders(client), { userId: actor.userId, ...deps }) };
}

/**
 * „Prüfen und speichern“: meldet sich an, liest die Ordnerliste und
 * speichert erst danach (Passwort verschlüsselt). Beim ersten Verbinden ist
 * „Brain“ vorgewählt, falls es den Ordner gibt. Wirft `MailError` mit
 * konkreter Art (`auth`, `tls`, `blocked`, `starttls` …).
 */
export async function saveMailAccount(actor: Actor, raw: MailAccountInput, deps: MailDeps = {}): Promise<{ account: MailAccountView; check: MailCheckResult }> {
  await requireMailInbox(actor);
  const input = mailAccountInput.parse(raw);
  const host = normalizeImapHost(input.host);
  if (!tlsModeFor(host, input.port, deps.override)) throw new MailError("blocked", "Nur die IMAP-Ports 993 (TLS) und 143 (STARTTLS) sind erlaubt.");
  const existing = await prisma.mailAccount.findUnique({ where: { userId: actor.userId } });
  let password = input.password;
  const sameMailbox = Boolean(existing && existing.host === host && existing.port === input.port && existing.username === input.username);
  if (!password) {
    if (!existing || !sameMailbox) throw new ValidationError("Bitte das Passwort angeben (bei neuem Server, Port oder Benutzernamen immer).");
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
  let folders: FolderSpec[] = existing && sameMailbox ? parseFolderSpecs(existing.folders) : [];
  if (folders.length === 0) {
    const brain = findFolder(check.folders, DEFAULT_MAIL_FOLDER);
    if (brain?.selectable) folders = [{ path: brain.path, delimiter: brain.delimiter, subfolders: false }];
  }
  const data = {
    host,
    port: input.port,
    username: input.username,
    passwordEnc: sealSecret(password, MAIL_PASSWORD_PURPOSE),
    folders,
    mailboxKey: mailboxKeyOf(host, input.username),
    lastCheckedAt: new Date(),
  };
  const saved = await prisma.$transaction(async (tx) => {
    const row = await tx.mailAccount.upsert({ where: { userId: actor.userId }, create: { userId: actor.userId, ...data }, update: data });
    // Ohne Benutzername und Passwort: Wer Zugriff auf das AuditLog hat, soll das Postfach nicht kennen.
    await audit({ actor, action: existing ? "mail.update" : "mail.connect", entityType: "MailAccount", entityId: row.id, details: { host, port: input.port } }, tx);
    return row;
  });
  clearMailCache(actor.userId);
  return { account: view(saved), check };
}

/** „Verbindung prüfen“ mit den gespeicherten Angaben; liefert die Ordnerliste. */
export async function checkMailAccount(actor: Actor, deps: MailDeps = {}): Promise<MailCheckResult> {
  const acc = await loadMailAccount(actor);
  requireMailRate(actor, "mailCheck");
  const check = await probe(actor, acc.creds, deps);
  await prisma.mailAccount.update({ where: { id: acc.id }, data: { lastCheckedAt: new Date() } });
  return check;
}

/** Ordnerliste des eigenen Postfachs für die Auswahl (live, begrenzt über `mailFetch`). */
export async function listMailFolders(actor: Actor, deps: MailDeps = {}): Promise<ServerFolder[]> {
  const acc = await loadMailAccount(actor);
  requireMailRate(actor, "mailFetch");
  return withImap(acc.creds, (client) => listFolders(client), { userId: actor.userId, ...deps });
}

export const mailFoldersInput = z.array(folderSpecSchema.pick({ path: true, subfolders: true })).max(MAIL_FOLDERS_MAX, `Höchstens ${MAIL_FOLDERS_MAX} Ordner.`);

/**
 * Ordner wählen: jeder muss in der aktuellen Liste des Servers stehen und
 * wählbar sein (`\Noselect` wie `[Gmail]` nicht). Das Trennzeichen kommt
 * vom Server.
 */
export async function setMailFolders(actor: Actor, raw: z.input<typeof mailFoldersInput>, deps: MailDeps = {}): Promise<FolderSpec[]> {
  const input = mailFoldersInput.parse(raw);
  const list = await listMailFolders(actor, deps);
  const specs: FolderSpec[] = [];
  for (const f of input) {
    if (specs.some((s) => s.path === f.path)) continue;
    const found = findFolder(list, f.path);
    if (!found) throw new ValidationError(`Den Ordner „${f.path.slice(0, 120)}“ gibt es im Postfach nicht (mehr).`);
    if (!found.selectable) throw new ValidationError(`„${f.path.slice(0, 120)}“ ist kein Ordner mit Mails (z. B. ein Systemordner) und nicht wählbar.`);
    specs.push({ path: found.path, delimiter: found.delimiter, subfolders: f.subfolders });
  }
  const row = await prisma.$transaction(async (tx) => {
    const r = await tx.mailAccount.update({ where: { userId: actor.userId }, data: { folders: specs } });
    await audit({ actor, action: "mail.folders", entityType: "MailAccount", entityId: r.id, details: { count: specs.length } }, tx);
    return r;
  });
  clearMailCache(actor.userId);
  return parseFolderSpecs(row.folders);
}

/**
 * „Verbindung entfernen“: löscht Zugangsdaten und Zwischenspeicher. Die
 * Zuordnungen „übernommen → Notiz“ bleiben (nur Prüfwerte) — verbindet die
 * Person dasselbe Postfach wieder, erkennt die App Übernommenes weiterhin.
 * Geht auch bei ausgeschaltetem Posteingang (eigene Daten entfernen).
 */
export async function removeMailAccount(actor: Actor): Promise<boolean> {
  if (!canUseMailInbox(actor)) throw new AccessDeniedError();
  const removed = await prisma.$transaction(async (tx) => {
    const row = await tx.mailAccount.findUnique({ where: { userId: actor.userId }, select: { id: true } });
    if (!row) return false;
    await tx.mailAccount.delete({ where: { id: row.id } });
    await audit({ actor, action: "mail.disconnect", entityType: "MailAccount", entityId: row.id }, tx);
    return true;
  });
  clearMailCache(actor.userId);
  return removed;
}
