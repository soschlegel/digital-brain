import { diffDays, zonedDate, DEFAULT_TIME_ZONE } from "./zone";

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatDate(at: Date, timeZone: string): string {
  let f = formatters.get(timeZone);
  if (!f) formatters.set(timeZone, (f = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", year: "numeric", timeZone })));
  return f.format(at);
}

/**
 * Kurze relative Zeitangabe für Listen: „gerade eben“, „vor 5 Min.“, „vor
 * 2 Std.“, „gestern“, „vor 3 Tagen“, ab einer Woche das Datum. „Gestern“
 * und die Tage zählen nach Kalendertagen in Europe/Berlin. Rein —
 * serverseitig mit einem festen `now` erzeugt, damit es keine
 * Hydration-Abweichung gibt; die genaue Zeit steht im `title`.
 */
export function relativeTime(at: Date, now: Date, timeZone = DEFAULT_TIME_ZONE): string {
  const sec = Math.round((now.getTime() - at.getTime()) / 1000);
  if (sec < 0) return formatDate(at, timeZone); // Datum in der Zukunft (Uhren nicht gleich)
  if (sec < 60) return "gerade eben";
  const min = Math.floor(sec / 60);
  const days = diffDays(zonedDate(at, timeZone), zonedDate(now, timeZone));
  if (min < 60) return `vor ${min} Min.`;
  if (days === 0) return `vor ${Math.floor(min / 60)} Std.`;
  if (days === 1) return "gestern";
  if (days < 7) return `vor ${days} Tagen`;
  return formatDate(at, timeZone);
}
