/** Grenzen der Sprachnotiz — auch im Browser genutzt (ohne Server-Abhängigkeiten). */

/** Höchstdauer einer Aufnahme (Sekunden); danach hält die Aufnahme von selbst an. */
export const VOICE_MAX_SECONDS = 5 * 60;

/** Kürzere Aufnahmen werden verworfen (versehentliches Tippen). */
export const VOICE_MIN_SECONDS = 1;

/** Ordner am Eingang, in dem die Aufnahmen liegen. */
export const VOICE_FOLDER = "Sprachnotizen";

/** Aufnahmeformate in der Reihenfolge der Vorliebe → Dateiendung (lib/content/mime.ts kennt sie als Audio). */
export const VOICE_FORMATS: ReadonlyArray<{ mime: string; ext: string }> = [
  { mime: "audio/webm;codecs=opus", ext: "weba" },
  { mime: "audio/webm", ext: "weba" },
  { mime: "audio/mp4", ext: "m4a" },
  { mime: "audio/ogg;codecs=opus", ext: "ogg" },
];

/** Endung zum Typ, den der Browser tatsächlich liefert (`audio/webm;codecs=opus` → `weba`). */
export function voiceExtension(mime: string): string {
  const base = mime.toLowerCase().split(";")[0].trim();
  if (base === "audio/mp4" || base === "video/mp4") return "m4a";
  if (base === "audio/ogg") return "ogg";
  return "weba";
}

/** „Sprachnotiz 2026-12-22 14-03-05.weba“ (Ortszeit des Geräts; Doppelpunkte sind in Dateinamen schlecht). */
export function voiceFileName(now: Date, ext: string): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `Sprachnotiz ${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}-${p(now.getMinutes())}-${p(now.getSeconds())}.${ext}`;
}
