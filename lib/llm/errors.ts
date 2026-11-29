/**
 * Fehlerarten der LLM-Anbindung. Wichtig ist die Unterscheidung, ob der
 * ENDPUNKT gerade nicht kann (nicht erreichbar, Zeitlimit, überlastet,
 * Schlüssel abgelehnt) oder ob nur DIESE Anfrage nicht passt (zu groß,
 * abgelehnt, unbrauchbare Antwort): Im ersten Fall warten Hintergrund-Jobs
 * und laufen später nach, im zweiten endet der Job ohne Wiederholung.
 */
import { AppError } from "@/lib/errors";

export type LlmErrorKind =
  /** Verbindung nicht möglich (Rechner aus, falsche Adresse, DNS). */
  | "unreachable"
  /** Zeitlimit überschritten. */
  | "timeout"
  /** 401/403: Schlüssel fehlt oder ist falsch. */
  | "unauthorized"
  /** 429 oder 529: Anbieter-Grenze bzw. überlastet. */
  | "rate_limited"
  /** 5xx des Dienstes. */
  | "server"
  /** 413 bzw. Antwort zu groß. */
  | "too_large"
  /** Sonstige 4xx: Anfrage abgelehnt (z. B. unbekanntes Modell). */
  | "rejected"
  /** Antwort nicht lesbar (kein JSON, falsches Format, Weiterleitung). */
  | "invalid"
  /** Abgebrochen (Nutzer oder Herunterfahren). */
  | "aborted";

const MESSAGES: Record<LlmErrorKind, string> = {
  unreachable: "Der KI-Endpunkt ist nicht erreichbar (Rechner aus oder Adresse falsch).",
  timeout: "Der KI-Endpunkt hat nicht rechtzeitig geantwortet.",
  unauthorized: "Der KI-Endpunkt hat den Zugang abgelehnt (API-Schlüssel fehlt oder ist falsch).",
  rate_limited: "Der KI-Endpunkt ist ausgelastet oder die Anfragegrenze ist erreicht. Bitte später noch einmal versuchen.",
  server: "Der KI-Endpunkt meldet einen Fehler.",
  too_large: "Die Anfrage ist für den KI-Endpunkt zu groß.",
  rejected: "Der KI-Endpunkt hat die Anfrage abgelehnt.",
  invalid: "Die Antwort des KI-Endpunkts ist nicht lesbar.",
  aborted: "Abgebrochen.",
};

/** Fehlerarten, bei denen der Endpunkt als „gerade nicht verfügbar“ gilt (Backoff, Jobs warten). */
export const ENDPOINT_LEVEL: ReadonlySet<LlmErrorKind> = new Set(["unreachable", "timeout", "unauthorized", "rate_limited", "server"]);

export class LlmError extends AppError {
  readonly kind: LlmErrorKind;
  /** Wartezeit laut Dienst (Retry-After), Millisekunden. */
  readonly retryAfterMs: number | null;
  constructor(kind: LlmErrorKind, detail?: string, retryAfterMs: number | null = null) {
    // Details stammen vom Dienst (Fehlertext); gekürzt, ohne Steuerzeichen.
    const clean = detail?.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 200);
    super(clean ? `${MESSAGES[kind]} (${clean})` : MESSAGES[kind], kind === "unauthorized" ? 502 : 503);
    this.name = "LlmError";
    this.kind = kind;
    this.retryAfterMs = retryAfterMs;
  }

  get endpointLevel(): boolean {
    return ENDPOINT_LEVEL.has(this.kind);
  }
}

export function llmErrorMessage(kind: LlmErrorKind): string {
  return MESSAGES[kind];
}
