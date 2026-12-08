/**
 * YouTube-Videos an gespeicherten Links erkennen und Adressen bilden — rein,
 * auch im Browser (tests/misc/youtube.test.ts).
 *
 * Erkannt werden nur eindeutige Video-Adressen: `youtube.com/watch?v=…`
 * (auch `m.` und `music.`), `youtu.be/…`, `/shorts/…`, `/embed/…`, `/live/…`
 * und `youtube-nocookie.com/embed/…`. Die Video-Id muss genau 11 Zeichen aus
 * `A–Z a–z 0–9 _ -` haben; alles andere (Kanäle, Listen ohne Video, Suche)
 * ist kein Video.
 */

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** Hosts von YouTube selbst (ohne Kurzlink-Host), klein. */
const MAIN_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);
const NOCOOKIE_HOSTS = new Set(["youtube-nocookie.com", "www.youtube-nocookie.com"]);

export function isYoutubeVideoId(id: string): boolean {
  return VIDEO_ID.test(id);
}

/** Video-Id aus einer Adresse, sonst null. */
export function youtubeVideoId(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  if (url.port) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const parts = url.pathname.split("/").filter(Boolean);

  if (host === "youtu.be") {
    return parts.length === 1 && VIDEO_ID.test(parts[0]) ? parts[0] : null;
  }
  const fromWatch = () => {
    if (parts.length !== 1 || parts[0] !== "watch") return null;
    const v = url.searchParams.getAll("v");
    return v.length === 1 && VIDEO_ID.test(v[0]) ? v[0] : null;
  };
  // YouTube Music: nur die eindeutige Video-Adresse (Alben, Playlists, Künstler nicht).
  if (host === "music.youtube.com") return fromWatch();
  if (NOCOOKIE_HOSTS.has(host)) {
    return parts.length === 2 && parts[0] === "embed" && VIDEO_ID.test(parts[1]) ? parts[1] : null;
  }
  if (!MAIN_HOSTS.has(host)) return null;
  if (parts[0] === "watch") return fromWatch();
  if (parts.length === 2 && ["shorts", "embed", "live", "v"].includes(parts[0]) && VIDEO_ID.test(parts[1])) return parts[1];
  return null;
}

/** Kanonische Adresse des Videos bei YouTube. */
export function youtubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}

/** Adresse, die das Video bei YouTube an der Stelle öffnet (ganze Sekunden). */
export function youtubeTimeUrl(videoId: string, seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${youtubeWatchUrl(videoId)}&t=${s}s`;
}

// ---------------------------------------------------------------------------
// Untertitelspuren und Auswahl
// ---------------------------------------------------------------------------

export type CaptionKind = "MANUAL" | "AUTO";

/** Eine angebotene Untertitelspur (ohne Abrufadresse). */
export type CaptionTrackInfo = {
  /** Stabile Kennung der Spur bei diesem Video (YouTube „vssId“ bzw. Ersatz). */
  id: string;
  /** Sprachcode, z. B. „de“, „en-US“. */
  language: string;
  /** Anzeigename, wie YouTube ihn liefert (z. B. „Englisch (automatisch erzeugt)“). */
  name: string;
  kind: CaptionKind;
};

/** „de-DE“ → „de“. */
export function languageBase(code: string): string {
  return code.toLowerCase().split(/[-_]/)[0] ?? "";
}

/**
 * Originalsprache des Videos: Die automatisch erzeugte Spur entsteht aus der
 * Tonspur — ihre Sprache ist die gesprochene. Ohne sie unbekannt.
 */
export function originalLanguage(tracks: readonly CaptionTrackInfo[]): string | null {
  return tracks.find((t) => t.kind === "AUTO")?.language ?? null;
}

/**
 * Vorgabe der Spur (Entscheidung des Eigentümers): manuelle Spur auf Deutsch,
 * sonst manuelle Spur in der Originalsprache, sonst die automatisch erzeugte
 * (Originalsprache). Gibt es weder Original noch Deutsch, die erste manuelle
 * Spur. Maschinelle Übersetzungen durch YouTube werden nie angefordert.
 * Mit `wanted` (Kennung) genau diese Spur oder null.
 */
export function chooseTrack<T extends CaptionTrackInfo>(tracks: readonly T[], wanted?: string | null): T | null {
  if (wanted) return tracks.find((t) => t.id === wanted) ?? null;
  const manual = tracks.filter((t) => t.kind === "MANUAL");
  const german = manual.find((t) => languageBase(t.language) === "de");
  if (german) return german;
  const original = originalLanguage(tracks);
  if (original) {
    const same =
      manual.find((t) => t.language.toLowerCase() === original.toLowerCase()) ?? manual.find((t) => languageBase(t.language) === languageBase(original));
    if (same) return same;
    const auto = tracks.find((t) => t.kind === "AUTO");
    if (auto) return auto;
  }
  return manual[0] ?? tracks[0] ?? null;
}

/** Bezeichnung einer Spur für die Auswahl, z. B. „Deutsch (de)“ bzw. „… · automatisch erzeugt“. */
export function trackLabel(t: Pick<CaptionTrackInfo, "language" | "name" | "kind">): string {
  const name = t.name.trim() || t.language;
  const auto = t.kind === "AUTO" && !/automatisch|auto-generated|automatic/i.test(name);
  return `${name} (${t.language})${auto ? " · automatisch erzeugt" : ""}`;
}
