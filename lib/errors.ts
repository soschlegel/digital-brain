/**
 * Fachliche Fehler der Dienste. Seiten, Server Actions und Route-Handler
 * übersetzen sie in Meldungen bzw. HTTP-Status (401/403/404/400/409).
 */
export class AppError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class UnauthenticatedError extends AppError {
  constructor(message = "Nicht angemeldet.") {
    super(message, 401);
  }
}

export class AccessDeniedError extends AppError {
  constructor(message = "Keine Berechtigung.") {
    super(message, 403);
  }
}

/** Meldung der Schreibsperre archivierter Projekte (lib/access, Regel 7). */
export const ARCHIVED_MESSAGE = "Dieses Projekt ist archiviert und schreibgeschützt.";

/**
 * Schreibversuch in einem archivierten Projekt (403). Eigene Klasse, damit
 * MCP einen eindeutigen Fehlercode und Git eine klare Meldung liefern kann;
 * als AccessDeniedError behandeln alle übrigen Stellen sie wie bisher.
 */
export class ArchivedProjectError extends AccessDeniedError {
  readonly code = "ARCHIVED";
  /** Was archiviert ist: das Projekt, das Topic des Orts oder der Eintrag selbst (Meldung an Oberfläche und MCP). */
  readonly scope: "project" | "topic" | "entry" = "project";
  constructor(message = ARCHIVED_MESSAGE) {
    super(message);
  }
}

/** Meldung der Schreibsperre archivierter Topics (lib/access, Regel 7). */
export const ARCHIVED_TOPIC_MESSAGE = "Dieses Topic ist archiviert und schreibgeschützt.";

/**
 * Schreibversuch in einem archivierten Topic. Unterklasse, damit jede
 * Stelle, die heute `ArchivedProjectError` behandelt (MCP-Code [ARCHIVED],
 * Git-Meldung, Sammelaktionen), das Topic-Archiv ohne Änderung mit abdeckt.
 */
export class ArchivedTopicError extends ArchivedProjectError {
  override readonly scope = "topic";
  constructor(message = ARCHIVED_TOPIC_MESSAGE) {
    super(message);
  }
}

/** Meldung der Schreibsperre einzeln archivierter Notizen und Links. */
export const ARCHIVED_ENTRY_MESSAGE = "Dieser Eintrag ist archiviert und schreibgeschützt. Zum Bearbeiten erst wiederherstellen.";

/** Schreibversuch an einer archivierten Notiz bzw. einem archivierten Link (Unterklasse wie oben). */
export class ArchivedEntryError extends ArchivedProjectError {
  override readonly scope = "entry";
  constructor(message = ARCHIVED_ENTRY_MESSAGE) {
    super(message);
  }
}

/** Eine Meldung für beides: „gibt es nicht“ und „kein Leserecht“. */
export const NOT_FOUND_MESSAGE = "Nicht gefunden — gelöscht oder für dich nicht sichtbar.";

/**
 * Fehlt etwas, das zu einer übergebenen Id gehört, immer OHNE eigenen Text
 * werfen: lib/access wirft für Unsichtbares dieselbe Vorgabe, und jeder andere
 * Wortlaut verriete, ob es die Id gibt. Eigene Texte („Version nicht
 * gefunden.“) erst nach bestandener Rechteprüfung oder dort, wo beide Fälle an
 * derselben Stelle enden.
 */
export class NotFoundError extends AppError {
  constructor(message = NOT_FOUND_MESSAGE) {
    super(message, 404);
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 400);
  }
}

export class ConflictError extends AppError {
  constructor(message: string) {
    super(message, 409);
  }
}

/** Rumpf der Anfrage über der Grenze (413). */
export class PayloadTooLargeError extends AppError {
  constructor(message = "Anfrage ist zu groß.") {
    super(message, 413);
  }
}

/** Falscher Inhaltstyp des Rumpfs (415). */
export class UnsupportedMediaTypeError extends AppError {
  constructor(message: string) {
    super(message, 415);
  }
}

/** Zu viele Anfragen in kurzer Zeit (429). */
export class RateLimitError extends AppError {
  constructor(readonly retryAfter: number) {
    super(`Zu viele Anfragen. Bitte in ${retryAfter} s erneut versuchen.`, 429);
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}
