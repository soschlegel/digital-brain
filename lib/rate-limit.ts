/**
 * Einfache Begrenzung von Anfragen im Speicher des Server-Prozesses (festes
 * Zeitfenster je Schlüssel). Bewusst ohne Datenbank: Die App läuft als EIN
 * Server-Prozess. Grenzen: gilt nur für diesen Prozess, ist nach einem
 * Neustart leer. Sie schützt vor Schleifen, Ratefluten auf die Anmeldung
 * und teurem Dauerfeuer (Suche bettet jede Anfrage ein, Uploads) — die
 * Abwehr großer Anfragefluten gehört in den Reverse-Proxy.
 *
 * Eigene Begrenzungen haben weiterhin: Git-HTTP (Fehlversuche je Adresse,
 * lib/git/auth-limit.ts), MFA (zusätzlich Fehlversuche je Nutzer in der
 * Datenbank, lib/auth/mfa-policy.ts), WebSocket (Verbindungen und Nachrichten je
 * Nutzer, lib/realtime/hub.ts).
 *
 * Rein bis auf `rateLimitResponse` (Web-Response), damit direkt testbar.
 */

export type RateRule = { limit: number; windowMs: number };
export type RateResult = { ok: true } | { ok: false; retryAfter: number };

type Entry = { count: number; resetAt: number };

const MAX_TRACKED = 20_000;

export class RateLimiter {
  private readonly entries = new Map<string, Entry>();

  /** Zählt einen Zugriff; liefert, ob er noch erlaubt ist. */
  hit(key: string, rule: RateRule, now = Date.now()): RateResult {
    const entry = this.entries.get(key);
    if (!entry || entry.resetAt <= now) {
      if (this.entries.size >= MAX_TRACKED) this.prune(now);
      this.entries.set(key, { count: 1, resetAt: now + rule.windowMs });
      return { ok: true };
    }
    entry.count += 1;
    if (entry.count > rule.limit) return { ok: false, retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
    return { ok: true };
  }

  /** Wäre der nächste Zugriff schon über der Grenze? Zählt nichts. */
  exceeded(key: string, rule: RateRule, now = Date.now()): boolean {
    const entry = this.entries.get(key);
    return Boolean(entry && entry.resetAt > now && entry.count >= rule.limit);
  }

  /**
   * Gibt einen gezählten Zugriff zurück (z. B. nach Erfolg, wenn nur
   * Fehlschläge zählen sollen). So lässt sich VOR der teuren Prüfung zählen,
   * ohne dass erfolgreiche Zugriffe die Grenze aufbrauchen.
   */
  release(key: string, now = Date.now()): void {
    const entry = this.entries.get(key);
    if (entry && entry.resetAt > now && entry.count > 0) entry.count -= 1;
  }

  private prune(now: number): void {
    for (const [k, v] of this.entries) if (v.resetAt <= now) this.entries.delete(k);
    while (this.entries.size >= MAX_TRACKED) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  reset(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

/** Abschalten (z. B. für Lasttests) mit RATE_LIMIT=off; Standard: an. */
export function rateLimitEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return (env.RATE_LIMIT ?? "").trim().toLowerCase() !== "off";
}

const MINUTE = 60_000;

/**
 * Regeln. Großzügig: normale Bedienung erreicht sie nicht.
 * - `auth`: Anmelde-Start und OAuth-Rückruf je Client-Adresse (eine
 *   Anmeldung = 2 Anfragen). Hinter einem Proxy ohne TRUST_PROXY teilen sich
 *   alle Nutzer diesen Zähler — dann ist er entsprechend hoch genug.
 * - `devLogin`: Dev-Login je Adresse (nur lokal/E2E aktiv; E2E meldet sich
 *   oft an).
 * - `search`: Suche je Nutzer (jede Anfrage wird eingebettet — CPU).
 * - `upload`: Datei-Uploads, Transfer-Einträge je Nutzer.
 * - `save`: Speichern von Grafiken je Nutzer (automatisches Speichern alle
 *   2 s Zeichenpause).
 * - `lookup`: Auswahl „Verweis einfügen“ und `@`-Vorschläge im Editor je
 *   Nutzer (beim Tippen, günstige Abfragen in der Datenbank — großzügig).
 * - `export`: ZIP-Export eines Projekts/Topics je Nutzer (liest alle
 *   Inhalte und Dateien eines Orts — teuer).
 */
export const RATE_RULES = {
  auth: { limit: 60, windowMs: 5 * MINUTE },
  devLogin: { limit: 300, windowMs: MINUTE },
  search: { limit: 60, windowMs: MINUTE },
  upload: { limit: 120, windowMs: MINUTE },
  save: { limit: 240, windowMs: MINUTE },
  lookup: { limit: 300, windowMs: MINUTE },
  // KI-Antworten in der Suche je Nutzer (lib/llm/answer.ts): eigener Topf,
  // weil jede Anfrage einen (womöglich kostenpflichtigen) Endpunkt belastet.
  llmAnswer: { limit: 10, windowMs: MINUTE },
  export: { limit: 10, windowMs: 10 * MINUTE },
  // Transkription anstoßen je Nutzer bzw. API-Key (lib/transcription): jeder
  // Auftrag belastet die CPU des Servers oder einen Endpunkt minutenlang.
  transcribe: { limit: 20, windowMs: 10 * MINUTE },
  // YouTube-Untertitel an Links holen je Nutzer bzw. API-Key
  // (lib/bookmarks/transcript.ts): jeder Klick fragt bei YouTube an — eng,
  // damit die Server-Adresse nicht als Bot auffällt.
  youtubeTranscript: { limit: 10, windowMs: 10 * MINUTE },
  // Topics per MCP anlegen je API-Key: ein Assistent legt einige wenige an;
  // eine Schleife soll ein Projekt nicht mit Topics fluten.
  topicCreate: { limit: 5, windowMs: MINUTE },
  // Inhalte per MCP verschieben (move_item) je API-Key: Verschieben ändert,
  // wer etwas sehen darf — eine Schleife soll nicht ganze Projekte umräumen.
  contentMove: { limit: 20, windowMs: MINUTE },
  // Commits per MCP (commit_repo_files) je API-Key: jeder Commit stößt einen
  // Index-Lauf an; eine Schleife soll ein Repo nicht mit Commits fluten.
  repoCommit: { limit: 30, windowMs: MINUTE },
  // Posteingang je Nutzer (lib/mail): „Prüfen und speichern“ meldet sich mit
  // frei eingegebenen Zugangsdaten an einem fremden Server an — eng begrenzt,
  // damit niemand über diese Instanz Passwörter durchprobiert. Je NUTZER (nicht
  // je Postfach — sonst ließe sich die Grenze mit neuen Benutzernamen
  // umgehen): 10 reichen, um 5 Postfächer mit je einem Fehlversuch einzurichten.
  mailCheck: { limit: 10, windowMs: 10 * MINUTE },
  // Dateien per MCP von einer Adresse laden (lib/content/url-upload.ts) je
  // API-Key: jeder Aufruf geht ins Internet — eine Schleife soll die Instanz
  // nicht zum Download-Dienst machen.
  urlUpload: { limit: 20, windowMs: 10 * MINUTE },
  // Upload-Tickets per MCP ausstellen (request_file_upload) je API-Key.
  uploadTicket: { limit: 30, windowMs: MINUTE },
  // Unbekannte/abgelaufene/benutzte Upload-Adressen je Client (PUT
  // /api/mcp/upload/<token>, ohne Anmeldung): Wer Tokens rät, bekommt danach
  // für den Rest des Fensters nur noch dieselbe Absage — auch für gültige.
  uploadTicketMiss: { limit: 20, windowMs: 10 * MINUTE },
  // Abrufe der eigenen Postfächer (Liste ohne Zwischenspeicher — ein Aufruf
  // zählt einmal, egal wie viele Postfächer —, „Aktualisieren“, Ordnerliste,
  // Mail öffnen, Übernehmen) — normale Bedienung erreicht das nicht.
  mailFetch: { limit: 60, windowMs: 5 * MINUTE },
  // Öffentliche Teilen-Links (lib/shares/public.ts), alle je Client-Adresse
  // bzw. je Link — ohne Anmeldung gibt es keinen Nutzer:
  // - `shareView`: Abrufe der Seite und ihrer Dateien (ein Leser mit ein paar
  //   Bildern bleibt weit darunter),
  // - `shareMiss`: Abrufe unbekannter/ungültiger Links — wer Tokens rät, sieht
  //   danach für den Rest des Fensters nur noch „nicht gefunden“, auch für
  //   gültige (kein Unterschied im Antwortverhalten),
  // - `sharePasswordLink`/`sharePasswordClient`: falsche Passwörter je Link und
  //   je Absender; danach Wartezeit.
  shareView: { limit: 240, windowMs: MINUTE },
  shareMiss: { limit: 20, windowMs: 10 * MINUTE },
  //   Gezählt wird VOR der (teuren) scrypt-Prüfung, ein Erfolg gibt seinen
  //   Zähler zurück: So prüfen auch gleichzeitige Anfragen höchstens so viele
  //   Passwörter, wie die Grenze erlaubt.
  sharePasswordLink: { limit: 10, windowMs: 15 * MINUTE },
  sharePasswordClient: { limit: 20, windowMs: 15 * MINUTE },
  // Prüfungen des zweiten Faktors (TOTP- und Wiederherstellungscode) je
  // Nutzer, gezählt VOR der Prüfung, ein Erfolg gibt seinen Zähler zurück.
  // Ergänzt die Sperre in der Datenbank (lib/auth/mfa-policy.ts: 5 frei, dann
  // wachsende Wartezeit): Gleichzeitige Anfragen kommen hier nicht über die
  // Grenze, auch nicht zwischen Lesen und Schreiben der Datenbank. 10 in 15
  // min wie `sharePasswordLink` — wer sich fünfmal vertippt, wartet ohnehin
  // schon wegen der Datenbank-Sperre.
  mfa: { limit: 10, windowMs: 15 * MINUTE },
  // Neue öffentliche Links je Nutzer (Web-Sitzung).
  shareCreate: { limit: 30, windowMs: 10 * MINUTE },
} as const satisfies Record<string, RateRule>;

export type RateBucket = keyof typeof RATE_RULES;

const limiter = new RateLimiter();

/** Zählt eine Anfrage; `key` ist Nutzer-Id oder Client-Adresse. */
export function checkRate(bucket: RateBucket, key: string, now = Date.now()): RateResult {
  if (!rateLimitEnabled()) return { ok: true };
  return limiter.hit(`${bucket}:${key}`, RATE_RULES[bucket], now);
}

/** Ist die Grenze schon erreicht (ohne zu zählen)? Für „erst prüfen, nur Fehlschläge zählen“. */
export function rateExceeded(bucket: RateBucket, key: string, now = Date.now()): boolean {
  if (!rateLimitEnabled()) return false;
  return limiter.exceeded(`${bucket}:${key}`, RATE_RULES[bucket], now);
}

/** Gibt einen mit `checkRate` gezählten Zugriff zurück (nur Fehlschläge sollen zählen). */
export function releaseRate(bucket: RateBucket, key: string, now = Date.now()): void {
  if (!rateLimitEnabled()) return;
  limiter.release(`${bucket}:${key}`, now);
}

/** 429 mit Retry-After, oder null wenn erlaubt. */
export function rateLimitResponse(bucket: RateBucket, key: string): Response | null {
  const r = checkRate(bucket, key);
  if (r.ok) return null;
  return Response.json(
    { error: `Zu viele Anfragen. Bitte in ${r.retryAfter} s erneut versuchen.` },
    { status: 429, headers: { "Retry-After": String(r.retryAfter), "Cache-Control": "no-store" } },
  );
}

/** Nur für Tests. */
export function resetRateLimits(): void {
  limiter.reset();
}
