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

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}
