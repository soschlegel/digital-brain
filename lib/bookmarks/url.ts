/**
 * Adressen gesammelter Links prüfen und normalisieren (rein, auch im Browser
 * genutzt — z. B. erkennt die Schnellnotiz damit „nur eine Adresse“).
 *
 * Streng und zentral: nur http/https, keine Zugangsdaten (`user:pass@`),
 * keine Steuer- oder Leerzeichen, Längenlimit. `javascript:`, `data:`,
 * `file:` usw. werden abgelehnt. Normalisiert wird über den WHATWG-URL-Parser
 * (Schema und Host klein, IDN als Punycode, Standard-Port weg, Prozent-
 * Kodierung vereinheitlicht); das #Fragment bleibt erhalten, weil es oft
 * eine Stelle auf der Zielseite meint.
 *
 * Interne Hosts (z. B. Intranet) sind hier erlaubt — die App ruft die
 * Adressen nie ab. Ein späterer Abruf („Ziele auswerten“) muss selbst prüfen
 * (siehe docs/komponenten/links.md, SSRF-Schutz wie lib/git/mirror-url.ts).
 */
export const BOOKMARK_URL_MAX = 2048;

export class BookmarkUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BookmarkUrlError";
  }
}

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** „example.org/pfad“ ohne Schema: Host mit Punkt, optional Port, dann Pfad/Abfrage/Fragment oder Ende. */
const BARE_HOST = /^[^\s/:?#@]+\.[^\s/:?#@]+(?::\d{1,5})?(?:[/?#]|$)/;

/**
 * Prüft und normalisiert eine Adresse. Ohne Schema wird `https://`
 * angenommen, wenn der Text wie ein Host mit Pfad aussieht
 * („example.org/x“). Wirft BookmarkUrlError mit deutscher Meldung.
 */
export function normalizeBookmarkUrl(raw: string): string {
  const text = raw.trim();
  if (!text) throw new BookmarkUrlError("Adresse fehlt.");
  if (text.length > BOOKMARK_URL_MAX) throw new BookmarkUrlError(`Adresse ist zu lang (höchstens ${BOOKMARK_URL_MAX} Zeichen).`);
  // Der URL-Parser entfernte Tabs/Zeilenumbrüche stillschweigend — lieber ablehnen.
  if (/[\s\u0000-\u001f\u007f]/.test(text)) throw new BookmarkUrlError("Adresse darf keine Leer- oder Steuerzeichen enthalten.");
  let candidate = text;
  if (!HAS_SCHEME.test(text) || /^[^:/]+\.[^:/]+:\d{1,5}(?:[/?#]|$)/.test(text)) {
    if (!BARE_HOST.test(text)) throw new BookmarkUrlError("Das ist keine Web-Adresse (http:// oder https://).");
    candidate = `https://${text}`;
  }
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new BookmarkUrlError("Adresse ist ungültig.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new BookmarkUrlError("Nur http:// und https://-Adressen sind erlaubt.");
  if (url.username || url.password) throw new BookmarkUrlError("Zugangsdaten (Name:Passwort@) gehören nicht in die Adresse.");
  if (!url.hostname) throw new BookmarkUrlError("Adresse ohne Host.");
  const out = url.href;
  if (out.length > BOOKMARK_URL_MAX) throw new BookmarkUrlError(`Adresse ist zu lang (höchstens ${BOOKMARK_URL_MAX} Zeichen).`);
  return out;
}

/** Wie normalizeBookmarkUrl, aber null statt Ausnahme. */
export function tryNormalizeBookmarkUrl(raw: string): string | null {
  try {
    return normalizeBookmarkUrl(raw);
  } catch {
    return null;
  }
}

/** Host einer (normalisierten) Adresse für die Anzeige, ohne „www.“ (IDN bleibt Punycode). */
export function bookmarkHost(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Titel, wenn keiner angegeben ist: Host + Pfad (ohne abschließenden Schrägstrich), z. B. „example.org/docs/start“. */
export function titleFromUrl(url: string, max = 200): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url.slice(0, max);
  }
  const path = safeDecode(u.pathname).replace(/\/+$/, "");
  const title = `${u.host.replace(/^www\./i, "")}${path}`;
  return title.length > max ? `${title.slice(0, max - 1)}…` : title;
}

/**
 * Ist der Text genau EINE Web-Adresse (z. B. in der Schnellnotiz oder beim
 * Teilen)? Liefert sie normalisiert, sonst null. Nur mit Schema http(s)://,
 * damit „siehe beispiel.de“ als Notiz durchgeht.
 */
export function singleUrlIn(text: string): string | null {
  const t = text.trim();
  if (!/^https?:\/\/\S+$/i.test(t)) return null;
  return tryNormalizeBookmarkUrl(t);
}

/**
 * Enthält der Text genau EINE Web-Adresse neben weiterem Text? So teilen
 * viele Apps (z. B. Shops): „Angebot: … https://…“. Liefert die Adresse
 * normalisiert und den übrigen Text; bei keiner oder mehreren Adressen null
 * (dann ist unklar, welche gemeint ist).
 */
export function embeddedUrlIn(text: string): { url: string; rest: string } | null {
  const matches = [...text.matchAll(/https?:\/\/[^\s<>"']+/gi)];
  if (matches.length !== 1) return null;
  // Satzzeichen direkt hinter der Adresse gehören zum Satz, nicht zur Adresse.
  const raw = matches[0][0].replace(/[.,;:!?)\]]+$/, "");
  const url = tryNormalizeBookmarkUrl(raw);
  if (!url) return null;
  const start = matches[0].index;
  const rest = `${text.slice(0, start)} ${text.slice(start + raw.length)}`.replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
  return { url, rest };
}
