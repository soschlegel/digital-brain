/**
 * Herkunftsprüfung für den WebSocket-Upgrade (Schutz gegen
 * Cross-Site-WebSocket-Hijacking): Browser schicken das Sitzungs-Cookie
 * auch bei Verbindungen, die eine fremde Seite öffnet — nur der
 * `Origin`-Header verrät das. Erlaubt ist genau die eigene Herkunft:
 * die aus AUTH_URL oder die des angefragten Hosts (X-Forwarded-Host vor
 * Host, wie bei den Route-Handlern). Ohne Origin keine Verbindung.
 */
export type OriginContext = {
  host?: string | null;
  forwardedHost?: string | null;
  /** Öffentliche Adresse der App (AUTH_URL). */
  authUrl?: string | null;
};

function hostOf(protocol: string, host: string): string | null {
  try {
    // Über URL normalisieren: Kleinschreibung, Standardport entfällt.
    return new URL(`${protocol}//${host}`).host;
  } catch {
    return null;
  }
}

export function isAllowedOrigin(origin: string | null | undefined, ctx: OriginContext): boolean {
  if (!origin) return false;
  let o: URL;
  try {
    o = new URL(origin);
  } catch {
    return false; // auch "null" (Sandbox, file://)
  }
  if (o.protocol !== "http:" && o.protocol !== "https:") return false;
  if (ctx.authUrl) {
    try {
      if (new URL(ctx.authUrl).origin === o.origin) return true;
    } catch {
      // ungültige AUTH_URL: nur der Host zählt
    }
  }
  const raw = ctx.forwardedHost?.split(",")[0]?.trim() || ctx.host?.trim();
  if (!raw) return false;
  return hostOf(o.protocol, raw) === o.host;
}
