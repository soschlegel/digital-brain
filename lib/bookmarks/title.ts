/**
 * Titelwahl für gesammelte Links (rein, ohne Netz, auch im Browser nutzbar).
 *
 * Anlass: Vom Handy geteilte Links hießen „Reddit“, „TikTok - Make Your
 * Day“ oder nur wie ihre Adresse. Große Plattformen liefern unbekannten
 * Abrufern oft nur ihren Markennamen als Seitentitel, und die teilende App
 * schickt als Titel oft ihren eigenen Namen. Darum werden mehrere
 * Kandidaten der Reihe nach bewertet:
 *
 * 1. Titel der abgerufenen Seite (og:title vor <title>, nur wenn der Abruf
 *    eingeschaltet war und geklappt hat),
 * 2. der beim Teilen mitgegebene Titel,
 * 3. der Anfang des mitgeteilten Texts (ohne Adressen, an einer Wortgrenze
 *    gekürzt),
 * 4. ein aus der Adresse gebildeter Titel („reddit.com · r/Kochen ·
 *    Sauerteig anfängerfragen“).
 *
 * „Nichtssagende“ Kandidaten (leer, die Adresse selbst, nur der Seiten-
 * bzw. Markenname, bekannte Platzhalter wie „Just a moment…“) werden
 * übersprungen. Keine dienstspezifischen Schnittstellen: Alles ergibt sich
 * aus Titel, Text und Adresse.
 *
 * Alle Ergebnisse sind schlichter Text: Steuer- und Richtungszeichen fliegen
 * raus, Länge ist begrenzt. Angezeigt werden sie nur als Textknoten.
 */
import { titleFromUrl } from "./url";

export const AUTO_TITLE_MAX = 200;
/** Länge des Textanfangs als Titel — lang genug zum Wiedererkennen, kurz genug für eine Listenzeile. */
export const TEXT_LEAD_MAX = 90;
/** Seitenname als Vorsatz („Reddit: …“) nur, wenn er kurz ist. */
const BRAND_MAX = 40;

export type TitleSource = "page" | "shared" | "text" | "url";

export type TitleCandidates = {
  /** Normalisierte Adresse des Links. */
  url: string;
  /** Titel der abgerufenen Seite (fremder Text). */
  pageTitle?: string | null;
  /** og:site_name bzw. application-name der Seite (fremder Text). */
  siteName?: string | null;
  /** Beim Teilen mitgegebener Titel bzw. ein früher automatisch vergebener. */
  sharedTitle?: string | null;
  /** Mitgeteilter Text bzw. Beschreibung des Links. */
  sharedText?: string | null;
};

// Steuerzeichen (C0/C1), Zeichen für Schreibrichtung und unsichtbare Breiten:
// in einem Titel nur Mittel zum Täuschen.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\ufff9-\ufffb]/g;

/** Fremden Text als einzeilige Titel-Zutat säubern: Steuerzeichen raus, Leerraum zusammenfassen. */
export function cleanTitleText(s: string | null | undefined): string {
  if (!s) return "";
  return s.replace(UNSAFE, " ").replace(/\s+/g, " ").trim();
}

/** Kürzt an einer Wortgrenze mit „…“ (hart, wenn das erste Wort schon zu lang ist). */
export function cutAtWord(s: string, max: number): string {
  if (s.length <= max) return s;
  const head = s.slice(0, max - 1);
  const space = head.lastIndexOf(" ");
  const cut = space >= max * 0.5 ? head.slice(0, space) : head;
  return `${cut.replace(/[\s,;:.\-–—|·]+$/, "")}…`;
}

/** Vergleichsform: klein, ohne Akzente, nur Buchstaben und Ziffern. */
function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * Titel, die nichts über den Inhalt sagen: Startseiten-Titel großer
 * Plattformen, Schutz- und Fehlerseiten, Anmeldemasken. Verglichen wird in
 * der Vergleichsform (Groß-/Kleinschreibung und Satzzeichen egal).
 */
const KNOWN_GENERIC = new Set(
  [
    "Reddit - Dive into anything",
    "Reddit - The heart of the internet",
    "Reddit: the front page of the internet",
    "TikTok - Make Your Day",
    "YouTube",
    "Instagram",
    "Facebook",
    "Log into Facebook",
    "Log in or sign up to view",
    "X",
    "Twitter",
    "Pinterest",
    "LinkedIn",
    "Threads",
    "Amazon.de",
    "Amazon.com",
    "Just a moment...",
    "Attention Required! | Cloudflare",
    "Access denied",
    "Forbidden",
    "403 Forbidden",
    "404 Not Found",
    "Not Found",
    "Page not found",
    "Seite nicht gefunden",
    "Before you continue",
    "Bevor Sie zu YouTube weitergehen",
    "Bevor Sie zu Google weitergehen",
    "Loading",
    "Loading...",
    "Please wait",
    "Redirecting",
    "Weiterleitung",
    "Untitled",
    "Document",
    "Error",
    "Fehler",
    "Login",
    "Log in",
    "Sign in",
    "Anmelden",
    "Anmeldung",
  ].map(norm),
);

/** Erste Unterlabels, die nur Varianten derselben Website sind. */
const HOST_PREFIXES = new Set(["www", "m", "mobile", "amp", "old", "new", "vm", "vt", "web"]);

/** Host ohne „www.“, „m.“ … (nur wenn danach noch eine Domain übrig bleibt). */
export function displayHost(url: string): string {
  let host: string;
  try {
    host = new URL(url).host.toLowerCase();
  } catch {
    return "";
  }
  const labels = host.split(".");
  while (labels.length > 2 && HOST_PREFIXES.has(labels[0])) labels.shift();
  return labels.join(".");
}

/** Markenname aus dem Host: „reddit“ aus www.reddit.com, „bbc“ aus bbc.co.uk. */
function hostBrand(url: string): string {
  const host = displayHost(url).replace(/:\d+$/, "");
  const labels = host.split(".");
  if (labels.length < 2) return labels[0] ?? "";
  const last = labels[labels.length - 1];
  const second = labels[labels.length - 2];
  // Zweistufige Endungen wie co.uk, com.au, co.at.
  if (labels.length >= 3 && last.length === 2 && second.length <= 3) return labels[labels.length - 3];
  return second;
}

function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return "";
  }
}

/** Hat die Adresse mehr als die Startseite? (Dann ist ein bloßer Markenname nichtssagend.) */
function hasPath(url: string): boolean {
  return pathOf(url).replace(/\/+/g, "/") !== "/";
}

/** Wörter (ab 3 Zeichen) aus dem Pfad, in Vergleichsform. */
function pathWords(url: string): Set<string> {
  const out = new Set<string>();
  for (const seg of pathOf(url).split("/")) {
    for (const w of safeDecode(seg).split(/[^\p{L}\p{N}]+/u)) {
      const n = norm(w);
      if (n.length >= 3) out.add(n);
    }
  }
  return out;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Teilt „Marke - Werbespruch“ bzw. „Titel | Marke“ an typischen Trennern. */
function splitTitleParts(t: string): string[] {
  return t
    .split(/\s+[-–—|·•:]\s+|:\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/**
 * Sagt der Titel nichts über diese eine Seite? Ja, wenn er leer ist, die
 * Adresse bzw. der Host selbst ist, in der Liste bekannter Platzhalter
 * steht oder — bei Adressen mit Pfad — nur aus dem Seitennamen besteht
 * (`siteName` bzw. Marke aus dem Host), ggf. mit kurzem Werbespruch
 * dahinter („TikTok - Make Your Day“), der kein Wort aus dem Pfad enthält.
 * Startseiten dürfen ihren Markennamen als Titel tragen.
 */
export function isGenericTitle(title: string | null | undefined, url: string, siteName?: string | null): boolean {
  const t = cleanTitleText(title);
  const n = norm(t);
  if (!n) return true;
  if (/^https?:\/\//i.test(t)) return true;
  if (n === norm(url) || n === norm(displayHost(url)) || n === norm(titleFromUrl(url, AUTO_TITLE_MAX))) return true;
  if (KNOWN_GENERIC.has(n)) return true;
  if (!hasPath(url)) return false;
  const brands = [hostBrand(url), cleanTitleText(siteName)].map(norm).filter((b) => b.length >= 2);
  if (brands.includes(n)) return true;
  const parts = splitTitleParts(t);
  if (parts.length >= 2 && brands.includes(norm(parts[0]))) {
    const rest = parts.slice(1).join(" ");
    const words = rest.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const inPath = pathWords(url);
    const overlaps = words.some((w) => inPath.has(norm(w)));
    if (words.length <= 5 && !overlaps) return true;
  }
  return false;
}

/**
 * Lesbarer Markenname für den Vorsatz „Reddit: …“: og:site_name, sonst der
 * vordere Teil eines nichtssagenden Titels, wenn er der Marke aus dem Host
 * entspricht („TikTok“ aus „TikTok - Make Your Day“, „Reddit“ als Titel der
 * teilenden App). Ohne passende Schreibweise: nichts (der Host steht in
 * der Liste ohnehin daneben).
 */
function brandName(c: TitleCandidates): string | null {
  const site = cleanTitleText(c.siteName);
  if (site && site.length <= BRAND_MAX) return site;
  const brand = norm(hostBrand(c.url));
  if (brand.length < 2) return null;
  for (const t of [c.pageTitle, c.sharedTitle]) {
    const first = splitTitleParts(cleanTitleText(t))[0];
    if (first && first.length <= BRAND_MAX && norm(first) === brand) return first;
  }
  return null;
}

/**
 * Anfang eines mitgeteilten Texts als Titel: ohne Adressen, erste Zeile mit
 * Inhalt, an einer Wortgrenze gekürzt. null, wenn kaum Buchstaben übrig
 * bleiben (nur Satzzeichen, Hashtag-Zeichen, Emoji).
 */
export function textLead(text: string | null | undefined, max = TEXT_LEAD_MAX): string | null {
  if (!text) return null;
  const withoutUrls = text.replace(/https?:\/\/\S+/gi, " ");
  for (const raw of withoutUrls.split(/\r?\n/)) {
    const line = cleanTitleText(raw).replace(/^[\s\-–—:|>•*#]+/, "").replace(/[\s\-–—:|>•]+$/, "");
    if ((line.match(/\p{L}/gu) ?? []).length >= 3) return cutAtWord(line, max);
  }
  return null;
}

/**
 * Wiederholt die Beschreibung nur den Titel? Fällt die Seite beim Anlegen
 * aus, wird der Anfang des mitgeteilten Texts zum Titel (`textLead`) — der
 * Text bleibt aber als Beschreibung stehen, und die Liste zeigte denselben
 * Satz zweimal. Verglichen wird in der Vergleichsform ohne Adressen; der
 * Titel darf mehr enthalten (Vorsatz „TikTok: …“). Ist die Beschreibung
 * länger als ein gekürzter Titel, sagt sie mehr und gilt nicht als
 * Wiederholung.
 *
 * Bewusst nur für die Anzeige: Gespeichert bleibt die Beschreibung, denn ein
 * späterer Abruf ersetzt einen automatischen Titel durch den Seitentitel —
 * eine beim Anlegen geleerte Beschreibung nähme den Text dann mit.
 */
export function descriptionRepeatsTitle(description: string | null | undefined, title: string | null | undefined): boolean {
  const d = norm(cleanTitleText((description ?? "").replace(/https?:\/\/\S+/gi, " ")));
  if (!d) return false;
  return norm(cleanTitleText(title)).includes(d);
}

/** Abschnitte ohne Aussage im Pfad (Ordner für Beiträge, Videos, Kurzlinks …). */
const NOISE_SEGMENTS = new Set([
  "comments",
  "comment",
  "s",
  "p",
  "post",
  "posts",
  "status",
  "statuses",
  "video",
  "videos",
  "watch",
  "shorts",
  "reel",
  "reels",
  "story",
  "stories",
  "amp",
  "index",
  "item",
  "items",
  "dp",
  "gp",
  "share",
  "t",
  "v",
  "embed",
  "live",
  "photo",
  "photos",
  "media",
]);
/** Diese kurzen Abschnitte gehören mit dem folgenden zusammen („r/Kochen“, „u/name“). */
const JOIN_NEXT = new Set(["r", "u"]);

/** Sieht ein Wort wie eine Kennung aus (Zahlen, zufällige Zeichenfolge)? */
function isIdWord(w: string): boolean {
  if (/^\d{2,}$/.test(w)) return true;
  // Buchstaben und Ziffern gemischt (Kurzkennungen, Teile von UUIDs wie „5b6a“).
  if (w.length >= 4 && /\d/.test(w) && /[A-Za-z]/.test(w) && /^[A-Za-z0-9]+$/.test(w)) return true;
  // Zufällige Kennungen ohne Ziffern: Großbuchstabe mitten zwischen kleinen („AbCdEf“).
  if (w.length >= 6 && /^[A-Za-z]+$/.test(w) && /[a-z][A-Z]/.test(w) && /[A-Z].*[A-Z].*[A-Z]/.test(w)) return true;
  return false;
}

/** Einen Pfadabschnitt lesbar machen oder null (Kennung, Rauschen). */
function readableSegment(raw: string): string | null {
  const seg = safeDecode(raw)
    .replace(/\.(html?|php|aspx?|jsp|shtml|cms)$/i, "")
    .trim();
  if (!seg || NOISE_SEGMENTS.has(seg.toLowerCase())) return null;
  if (seg.startsWith("@")) return cleanTitleText(seg).slice(0, 60) || null;
  const words = seg
    .split(/[-_+\s]+/)
    .filter(Boolean)
    .filter((w) => !isIdWord(w));
  // Ein einzelner Buchstabe am Ende bleibt oft von einer Kennung übrig („…-a-1f2e3d“).
  while (words.length > 1 && words[words.length - 1].length === 1) words.pop();
  if (words.length === 0) return null;
  if (words.length === 1 && words[0].length === 1) return null;
  const text = cleanTitleText(words.join(" "));
  if (!text) return null;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Titel aus der Adresse, lesbar gemacht: Host ohne „www.“, dann bis zu zwei
 * aussagekräftige Pfadabschnitte (der erste und der letzte), getrennt mit
 * „ · “. Bindestriche und Unterstriche werden Leerzeichen, Kennungen,
 * Dateiendungen und Abfrageparameter (Tracking) fallen weg.
 * „https://www.reddit.com/r/Kochen/comments/1abc2de/sauerteig_anfängerfragen/?utm_source=share“
 * → „reddit.com · r/Kochen · Sauerteig anfängerfragen“.
 */
export function readableUrlTitle(url: string, max = AUTO_TITLE_MAX): string {
  const host = displayHost(url);
  if (!host) return cutAtWord(cleanTitleText(url), max);
  const raw = pathOf(url).split("/").filter(Boolean);
  const parts: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const lower = safeDecode(raw[i]).toLowerCase();
    if (JOIN_NEXT.has(lower) && i + 1 < raw.length) {
      const next = cleanTitleText(safeDecode(raw[i + 1]));
      if (next && !isIdWord(next)) parts.push(`${lower}/${next}`);
      i++;
      continue;
    }
    const r = readableSegment(raw[i]);
    if (r) parts.push(r);
  }
  const shown = parts.length > 2 ? [parts[0], parts[parts.length - 1]] : parts;
  return cutAtWord([host, ...shown].join(" · "), max);
}

/** Vorsatz „Marke: …“, wenn die Marke im Kandidaten noch nicht vorkommt. */
function withBrand(candidate: string, brand: string | null): string {
  if (!brand) return candidate;
  if (norm(candidate).includes(norm(brand))) return candidate;
  return `${brand}: ${candidate}`;
}

/**
 * Wählt den Titel für einen Link aus den Kandidaten (Reihenfolge siehe
 * Kopfkommentar). Liefert Titel und Herkunft; der Titel ist gesäubert und
 * höchstens `AUTO_TITLE_MAX` Zeichen lang.
 */
export function chooseBookmarkTitle(c: TitleCandidates): { title: string; source: TitleSource } {
  const finish = (t: string) => cutAtWord(t, AUTO_TITLE_MAX);
  const page = cleanTitleText(c.pageTitle);
  if (page && !isGenericTitle(page, c.url, c.siteName)) return { title: finish(page), source: "page" };
  const brand = brandName(c);
  const shared = cleanTitleText(c.sharedTitle);
  if (shared && !isGenericTitle(shared, c.url, c.siteName)) return { title: finish(withBrand(shared, brand)), source: "shared" };
  const lead = textLead(c.sharedText);
  if (lead && !isGenericTitle(lead, c.url, c.siteName)) return { title: finish(withBrand(lead, brand)), source: "text" };
  return { title: readableUrlTitle(c.url), source: "url" };
}
