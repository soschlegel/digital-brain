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
  constructor(message = ARCHIVED_MESSAGE) {
    super(message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Nicht gefunden.") {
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

/** Zu viele Anfragen in kurzer Zeit (429). */
export class RateLimitError extends AppError {
  constructor(readonly retryAfter: number) {
    super(`Zu viele Anfragen. Bitte in ${retryAfter} s erneut versuchen.`, 429);
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}
