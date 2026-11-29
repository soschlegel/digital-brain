/**
 * Schmale Schnittstelle zu Google (OAuth-Token, Kalenderliste, Termin
 * anlegen, Widerruf). Nur feste Adressen aus der Konfiguration (Google bzw.
 * in Tests der Schein-Server), Zeitlimit, keine Weiterleitungen, kein
 * beliebiger URL-Abruf. Fehler werden zu verständlichen Meldungen mit Art
 * (`GoogleError.kind`), damit die Oberfläche passend reagiert.
 */
import { AppError } from "@/lib/errors";

import { HTTP_TIMEOUT_MS, type GoogleCalendarConfig } from "./config";

export type GoogleErrorKind = "revoked" | "client" | "api-disabled" | "scope" | "unauthorized" | "not-found" | "forbidden" | "denied" | "network" | "other";

const DOC = " Siehe docs/betrieb/zugangsdaten.md, Abschnitt 9.";

const MESSAGES: Record<GoogleErrorKind, string> = {
  revoked: "Die Verbindung zu Google wurde widerrufen oder ist abgelaufen. Bitte unter Einstellungen → Kalender neu verbinden.",
  client: "Google lehnt die Zugangsdaten der App ab (AUTH_GOOGLE_ID/AUTH_GOOGLE_SECRET falsch oder kein Client vom Typ Webanwendung)." + DOC,
  "api-disabled": "Die Google Calendar API ist im Google-Cloud-Projekt nicht aktiviert." + DOC,
  scope: "Der Zugriff auf Kalender wurde nicht (vollständig) erlaubt. Beim Verbinden beide Kalender-Berechtigungen bestätigen; fehlen sie im Zustimmungsbildschirm, dort ergänzen." + DOC,
  unauthorized: "Google hat den Zugriff abgelehnt (Token ungültig).",
  "not-found": "Den Zielkalender gibt es nicht mehr oder er ist für dieses Google-Konto nicht sichtbar. Bitte unter Einstellungen → Kalender neu wählen.",
  forbidden: "Für diesen Kalender hat das verbundene Google-Konto kein Schreibrecht. Bitte einen anderen Zielkalender wählen.",
  denied: "Der Zugriff wurde bei Google abgelehnt. Ist die App im Status „Test“, muss dein Google-Konto als Testnutzer eingetragen sein." + DOC,
  network: "Google ist gerade nicht erreichbar. Bitte später noch einmal versuchen.",
  other: "Google hat die Anfrage abgelehnt.",
};

export class GoogleError extends AppError {
  readonly kind: GoogleErrorKind;
  constructor(kind: GoogleErrorKind, detail?: string) {
    super(detail && kind === "other" ? `${MESSAGES.other} (${detail.slice(0, 200)})` : MESSAGES[kind], 502);
    this.name = "GoogleError";
    this.kind = kind;
  }
}

export type TokenResponse = { access_token: string; expires_in: number; refresh_token?: string; scope?: string; token_type?: string };
export type GoogleCalendar = { id: string; summary: string; primary: boolean; accessRole: string };
export type GoogleEventBody = {
  summary: string;
  description?: string;
  start: { date: string } | { dateTime: string; timeZone: string };
  end: { date: string } | { dateTime: string; timeZone: string };
  source?: { title: string; url: string };
};

async function call(url: string, init: RequestInit): Promise<{ status: number; json: Record<string, unknown> }> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(HTTP_TIMEOUT_MS), cache: "no-store" });
  } catch {
    throw new GoogleError("network");
  }
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = {};
  }
  return { status: res.status, json };
}

/** Fehler des Token-Endpunkts ({ error: "invalid_grant" … }). */
function tokenError(status: number, json: Record<string, unknown>): GoogleError {
  const e = typeof json.error === "string" ? json.error : "";
  if (e === "invalid_grant") return new GoogleError("revoked");
  if (e === "invalid_client" || e === "unauthorized_client") return new GoogleError("client");
  if (e === "access_denied") return new GoogleError("denied");
  return new GoogleError("other", e || `HTTP ${status}`);
}

/** Fehler der Calendar-API ({ error: { code, errors: [{ reason }], details: [{ reason }] } }). */
export function apiError(status: number, json: Record<string, unknown>): GoogleError {
  const err = (json.error ?? {}) as { message?: string; errors?: Array<{ reason?: string }>; details?: Array<{ reason?: string }> };
  const reasons = [...(err.errors ?? []).map((x) => x.reason), ...(err.details ?? []).map((x) => x.reason)].filter(Boolean) as string[];
  if (reasons.some((r) => /accessNotConfigured|SERVICE_DISABLED/i.test(r))) return new GoogleError("api-disabled");
  if (reasons.some((r) => /insufficientPermissions|SCOPE_INSUFFICIENT/i.test(r))) return new GoogleError("scope");
  if (status === 401) return new GoogleError("unauthorized");
  if (status === 404) return new GoogleError("not-found");
  if (status === 403) return new GoogleError("forbidden");
  return new GoogleError("other", err.message ?? `HTTP ${status}`);
}

export function createGoogleClient(cfg: GoogleCalendarConfig) {
  const form = (data: Record<string, string>) => ({
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(data).toString(),
  });
  return {
    authorizationUrl(opts: { state: string; codeChallenge: string; scopes: readonly string[]; loginHint?: string }): string {
      const q = new URLSearchParams({
        client_id: cfg.clientId,
        redirect_uri: cfg.redirectUri,
        response_type: "code",
        scope: opts.scopes.join(" "),
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: "false",
        state: opts.state,
        code_challenge: opts.codeChallenge,
        code_challenge_method: "S256",
      });
      if (opts.loginHint) q.set("login_hint", opts.loginHint);
      return `${cfg.authUrl}?${q.toString()}`;
    },

    async exchangeCode(code: string, codeVerifier: string): Promise<TokenResponse> {
      const r = await call(
        cfg.tokenUrl,
        form({ grant_type: "authorization_code", code, code_verifier: codeVerifier, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri }),
      );
      if (r.status !== 200 || typeof r.json.access_token !== "string") throw tokenError(r.status, r.json);
      return r.json as unknown as TokenResponse;
    },

    async refresh(refreshToken: string): Promise<TokenResponse> {
      const r = await call(cfg.tokenUrl, form({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: cfg.clientId, client_secret: cfg.clientSecret }));
      if (r.status !== 200 || typeof r.json.access_token !== "string") throw tokenError(r.status, r.json);
      return r.json as unknown as TokenResponse;
    },

    /** Widerruf bei Google; true = widerrufen (oder schon ungültig). */
    async revoke(token: string): Promise<boolean> {
      const r = await call(cfg.revokeUrl, form({ token }));
      return r.status === 200 || (r.status === 400 && r.json.error === "invalid_token");
    },

    async listCalendars(accessToken: string): Promise<GoogleCalendar[]> {
      const out: GoogleCalendar[] = [];
      let pageToken: string | undefined;
      for (let i = 0; i < 10; i++) {
        const q = new URLSearchParams({ minAccessRole: "writer", maxResults: "250", ...(pageToken ? { pageToken } : {}) });
        const r = await call(`${cfg.apiBase}/users/me/calendarList?${q.toString()}`, { headers: { Authorization: `Bearer ${accessToken}` } });
        if (r.status !== 200) throw apiError(r.status, r.json);
        for (const it of (r.json.items as Array<Record<string, unknown>> | undefined) ?? []) {
          if (typeof it.id !== "string") continue;
          out.push({ id: it.id, summary: String(it.summaryOverride ?? it.summary ?? it.id), primary: it.primary === true, accessRole: String(it.accessRole ?? "") });
        }
        pageToken = typeof r.json.nextPageToken === "string" ? r.json.nextPageToken : undefined;
        if (!pageToken) break;
      }
      return out;
    },

    async insertEvent(accessToken: string, calendarId: string, body: GoogleEventBody): Promise<{ id: string; htmlLink: string | null }> {
      const r = await call(`${cfg.apiBase}/calendars/${encodeURIComponent(calendarId)}/events`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (r.status !== 200 || typeof r.json.id !== "string") throw apiError(r.status, r.json);
      const link = typeof r.json.htmlLink === "string" && /^https:\/\/(www\.)?(google\.com|calendar\.google\.com)\//.test(r.json.htmlLink) ? r.json.htmlLink : null;
      return { id: r.json.id, htmlLink: link };
    },
  };
}

export type GoogleClient = ReturnType<typeof createGoogleClient>;
