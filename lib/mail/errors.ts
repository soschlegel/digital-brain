/**
 * Fehler beim Zugriff auf das IMAP-Postfach — mit fester Art, damit die
 * Oberfläche konkret sagen kann, was los ist („Anmeldung abgelehnt“,
 * „Ordner nicht gefunden“, „Zertifikat ungültig“ …). Die Meldungen nennen
 * nie Passwort oder Benutzername und geben keine Rohtexte des fremden
 * Servers weiter (die könnten beliebig lang sein oder Eingaben spiegeln).
 */
import { AppError } from "@/lib/errors";

export type MailErrorKind =
  | "blocked" // Adresse/Port nicht erlaubt (SSRF-Schutz)
  | "dns" // Host lässt sich nicht auflösen
  | "connect" // Verbindung abgelehnt / nicht erreichbar
  | "timeout" // Zeitlimit
  | "tls" // Zertifikat ungültig oder TLS gescheitert
  | "starttls" // Port 143 ohne STARTTLS — nie Klartext
  | "auth" // Anmeldung abgelehnt
  | "folder" // Ordner nicht gefunden (`folders` nennt die vorhandenen)
  | "too_large" // Mail größer als erlaubt
  | "not_found" // Mail ist nicht (mehr) im Ordner
  | "busy" // zu viele gleichzeitige Verbindungen
  | "protocol"; // sonstiger Fehler des Servers

const STATUS: Record<MailErrorKind, number> = {
  blocked: 400,
  dns: 502,
  connect: 502,
  timeout: 504,
  tls: 502,
  starttls: 502,
  auth: 400,
  folder: 400,
  too_large: 413,
  not_found: 404,
  busy: 429,
  protocol: 502,
};

export class MailError extends AppError {
  constructor(
    readonly kind: MailErrorKind,
    message: string,
    /** Bei `folder`: vorhandene Ordner zur Auswahl. */
    readonly folders: string[] = [],
  ) {
    super(message, STATUS[kind]);
  }
}

export function isMailError(err: unknown): err is MailError {
  return err instanceof MailError;
}
