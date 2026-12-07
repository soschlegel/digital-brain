/**
 * Eine IMAP-Sitzung mit harten Grenzen (`withImap`). Bibliothek: `imapflow`.
 *
 * - **Nur lesend:** Ordner werden ausschließlich mit EXAMINE geöffnet
 *   (`readOnly`), Inhalte nur mit `BODY.PEEK` geholt (setzt kein `\Seen`).
 *   Es gibt hier keine Funktion, die verschiebt, löscht, markiert oder sendet.
 * - **Verbindung** nur zum geprüften Ziel (lib/mail/target.ts): TLS von
 *   Anfang an (993) oder STARTTLS als Pflicht (143) — nie Anmeldung im
 *   Klartext; Zertifikat gegen den Hostnamen, mindestens TLS 1.2.
 * - **Zeitlimits:** Aufbau, Begrüßung und Funkstille je 10–20 s, dazu eine
 *   Frist für die ganze Sitzung (Standard 30 s). Danach wird die Verbindung
 *   hart geschlossen — eine Web-Anfrage hängt nie länger. Der Worker ist nicht
 *   beteiligt (Issue #60: lange blockierende Jobs).
 * - **Gleichzeitig** höchstens 6 Sitzungen je Nutzer (die Liste fragt bis zu
 *   5 Postfächer parallel ab, eine bleibt für Mail öffnen/Übernehmen) und 16
 *   im Prozess; mehr wird sofort abgelehnt („busy“), nicht gestaut. Mehr
 *   Sitzungen erleichtern kein Passwort-Raten: Anmeldungen mit neuen
 *   Zugangsdaten begrenzt `mailCheck` je Nutzer.
 * - **Größen:** einzelne Literale und Antworten begrenzt (Speicher).
 * - **Kein Protokoll:** Der Logger der Bibliothek ist aus — sonst landeten
 *   Befehle mit Benutzername im Log.
 */
import { ImapFlow } from "imapflow";

import type { LookupFn } from "@/lib/git/mirror-url";

import { MailError } from "./errors";
import { findFolder, MAIL_FOLDER_PATH_MAX, type ServerFolder } from "./folders";
import { resolveImapTarget, type MailTestOverride } from "./target";

export const IMAP_CONNECT_TIMEOUT_MS = 10_000;
export const IMAP_GREETING_TIMEOUT_MS = 10_000;
export const IMAP_SOCKET_TIMEOUT_MS = 20_000;
export const IMAP_SESSION_DEADLINE_MS = 30_000;
/** Größte Mail, die geholt wird (Quelle samt Anhängen). */
export const MAIL_MAX_BYTES = 25 * 1024 * 1024;
const MAX_SESSIONS_PER_USER = 6;
const MAX_SESSIONS_TOTAL = 16;

export type ImapCredentials = { host: string; port: number; username: string; password: string };

export type WithImapOptions = {
  /** Wem die Sitzung zählt (Begrenzung je Nutzer). */
  userId: string;
  deadlineMs?: number;
  /** Nur Tests: DNS ersetzen bzw. Test-Ausnahme vorgeben. */
  lookup?: LookupFn;
  override?: MailTestOverride | null;
};

const sessions = new Map<string, number>();
let sessionsTotal = 0;

function acquire(userId: string): () => void {
  const mine = sessions.get(userId) ?? 0;
  if (mine >= MAX_SESSIONS_PER_USER || sessionsTotal >= MAX_SESSIONS_TOTAL) {
    throw new MailError("busy", "Es läuft gerade schon eine Abfrage des Postfachs. Bitte einen Moment warten.");
  }
  sessions.set(userId, mine + 1);
  sessionsTotal++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    sessionsTotal--;
    const n = (sessions.get(userId) ?? 1) - 1;
    if (n <= 0) sessions.delete(userId);
    else sessions.set(userId, n);
  };
}

type ErrorLike = { code?: unknown; authenticationFailed?: unknown; tlsFailed?: unknown; serverResponseCode?: unknown; cause?: unknown; message?: unknown };

/** Übersetzt Fehler von imapflow/Node in eine feste Art mit verständlicher Meldung. */
export function classifyImapError(err: unknown, opts: { timedOut?: boolean } = {}): MailError {
  if (err instanceof MailError) return err;
  if (opts.timedOut) return new MailError("timeout", "Der Mailserver hat nicht rechtzeitig geantwortet (Zeitlimit).");
  const e = (err && typeof err === "object" ? err : {}) as ErrorLike;
  const cause = (e.cause && typeof e.cause === "object" ? e.cause : {}) as ErrorLike;
  const code = String(e.code ?? cause.code ?? "");
  const response = String(e.serverResponseCode ?? "").toUpperCase();
  if (e.authenticationFailed === true || response === "AUTHENTICATIONFAILED" || response === "AUTHORIZATIONFAILED") {
    return new MailError("auth", "Anmeldung abgelehnt: Benutzername oder Passwort stimmen nicht. Viele Anbieter verlangen ein App-Passwort statt des normalen Passworts.");
  }
  if (e.tlsFailed === true || code === "STARTTLS_INJECTION") {
    return new MailError("starttls", "Der Server bietet auf Port 143 keine sichere Verbindung (STARTTLS) an. Ohne Verschlüsselung meldet sich die App nicht an — bitte Port 993 verwenden.");
  }
  if (/CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_(GET|VERIFY)|HOSTNAME|ALTNAME/i.test(code)) {
    return new MailError("tls", "Das Zertifikat des Mailservers ist ungültig (abgelaufen, selbst ausgestellt oder für einen anderen Namen). Stimmt der Servername?");
  }
  if (code === "ECONNREFUSED") return new MailError("connect", "Verbindung abgelehnt: Auf diesem Port antwortet kein Mailserver.");
  if (code === "EHOSTUNREACH" || code === "ENETUNREACH" || code === "EADDRNOTAVAIL") return new MailError("connect", "Der Mailserver ist nicht erreichbar.");
  if (code === "ECONNRESET" || code === "EPIPE" || code === "NoConnection" || code === "ClosedAfterConnectTLS" || code === "ClosedAfterConnectText") {
    return new MailError("connect", "Der Mailserver hat die Verbindung getrennt.");
  }
  if (code === "ETIMEDOUT" || code === "CONNECT_TIMEOUT" || code === "GREETING_TIMEOUT" || code === "ETIMEOUT") {
    return new MailError("timeout", "Der Mailserver hat nicht rechtzeitig geantwortet (Zeitlimit).");
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return new MailError("dns", "Der Mailserver lässt sich nicht finden. Stimmt der Name?");
  return new MailError("protocol", "Der Mailserver hat die Anfrage abgelehnt oder unerwartet geantwortet.");
}

/**
 * Baut eine Sitzung auf, ruft `fn` und meldet sich wieder ab — alles
 * innerhalb der Frist. Fehler kommen immer als `MailError`.
 */
export async function withImap<T>(creds: ImapCredentials, fn: (client: ImapFlow) => Promise<T>, opts: WithImapOptions): Promise<T> {
  const release = acquire(opts.userId);
  let client: ImapFlow | null = null;
  let timedOut = false;
  let timer: NodeJS.Timeout | undefined;
  try {
    const target = await resolveImapTarget({ host: creds.host, port: creds.port }, { lookup: opts.lookup, override: opts.override });
    const imap = new ImapFlow({
      // Verbunden wird mit der geprüften Adresse; SNI und Zertifikat mit dem Namen.
      host: target.address,
      port: target.port,
      secure: target.tlsMode === "implicit",
      ...(target.tlsMode === "starttls" ? { doSTARTTLS: true } : {}),
      ...(target.servername ? { servername: target.servername } : {}),
      auth: { user: creds.username, pass: creds.password },
      tls: { rejectUnauthorized: true, minVersion: "TLSv1.2", ...(target.ca ? { ca: [target.ca] } : {}) },
      logger: false,
      clientInfo: { name: "Digital Brain" },
      disableAutoIdle: true,
      connectionTimeout: IMAP_CONNECT_TIMEOUT_MS,
      greetingTimeout: IMAP_GREETING_TIMEOUT_MS,
      socketTimeout: IMAP_SOCKET_TIMEOUT_MS,
      maxLiteralSize: MAIL_MAX_BYTES + 64 * 1024,
      maxResponseSize: MAIL_MAX_BYTES + 1024 * 1024,
    });
    client = imap;
    // Ohne Zuhörer würde ein spätes „error“-Ereignis den Prozess beenden.
    imap.on("error", () => undefined);
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        imap.close();
        reject(new MailError("timeout", "Der Mailserver hat nicht rechtzeitig geantwortet (Zeitlimit)."));
      }, opts.deadlineMs ?? IMAP_SESSION_DEADLINE_MS);
    });
    const work = (async () => {
      await imap.connect();
      return fn(imap);
    })();
    // Verliert `work` das Rennen, darf seine spätere Ablehnung nicht unbehandelt bleiben.
    work.catch(() => undefined);
    return await Promise.race([work, deadline]);
  } catch (err) {
    throw classifyImapError(err, { timedOut });
  } finally {
    if (timer) clearTimeout(timer);
    if (client) {
      const c = client;
      // Höflich abmelden, aber nie darauf warten müssen.
      if (c.usable && !timedOut) await Promise.race([c.logout().catch(() => undefined), new Promise((r) => setTimeout(r, 2000))]);
      c.close();
    }
    release();
  }
}

/** Höchstens so viele Ordner der Liste werden berücksichtigt (Schutz vor riesigen Listen). */
const FOLDER_LIST_MAX = 1000;

/** Ordner des Postfachs (IMAP LIST) mit Trennzeichen; `\Noselect` als nicht wählbar. */
export async function listFolders(client: ImapFlow): Promise<ServerFolder[]> {
  const list = await client.list();
  return list
    .slice(0, FOLDER_LIST_MAX)
    .filter((m) => m.path && m.path.length <= MAIL_FOLDER_PATH_MAX && !/[\u0000-\u001f\u007f]/.test(m.path))
    .map((m) => ({
      path: m.path,
      delimiter: m.delimiter && m.delimiter.length === 1 ? m.delimiter : null,
      selectable: !m.flags.has("\\Noselect") && !m.flags.has("\\NonExistent"),
    }))
    .sort((a, b) => a.path.localeCompare(b.path, "de"));
}

/**
 * Öffnet einen Ordner NUR LESEND (EXAMINE). Fehlt er oder ist er nicht
 * wählbar, `MailError("folder")` mit den wählbaren Ordnern.
 */
export async function openFolderReadOnly(client: ImapFlow, folder: string, list?: ServerFolder[]): Promise<{ path: string; exists: number; uidValidity: string }> {
  const folders = list ?? (await listFolders(client));
  const match = findFolder(folders, folder);
  if (!match || !match.selectable) {
    throw new MailError(
      "folder",
      `Den Ordner „${folder.slice(0, 120)}“ gibt es in diesem Postfach nicht (mehr). Lege ihn in deinem Mailprogramm an (bei Gmail: Label) oder wähle einen vorhandenen.`,
      folders.filter((f) => f.selectable).map((f) => f.path).slice(0, 200),
    );
  }
  const box = await client.mailboxOpen(match.path, { readOnly: true });
  return { path: box.path, exists: box.exists, uidValidity: String(box.uidValidity) };
}
