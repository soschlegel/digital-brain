/**
 * Herkunftsgerät grob aus dem User-Agent: „Betriebssystem · Browser“.
 * Gespeichert wird nur diese Kurzform — der volle User-Agent ist ein
 * Fingerabdruck und bleibt draußen. Reine Funktion (Server und Tests).
 */
export function deviceLabel(userAgent: string | null | undefined): string | null {
  const ua = (userAgent ?? "").slice(0, 1000);
  if (!ua) return null;

  let os: string | null = null;
  if (/iPhone|iPod/.test(ua)) os = "iPhone";
  else if (/iPad/.test(ua)) os = "iPad";
  else if (/Android/.test(ua)) os = "Android";
  else if (/Windows/.test(ua)) os = "Windows";
  else if (/CrOS/.test(ua)) os = "ChromeOS";
  else if (/Macintosh|Mac OS X/.test(ua)) os = "macOS";
  else if (/Linux/.test(ua)) os = "Linux";

  let browser: string | null = null;
  // Reihenfolge zählt: Edge/Opera/Samsung geben sich auch als Chrome aus, Chrome auch als Safari.
  if (/Edg(e|A|iOS)?\//.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/.test(ua)) browser = "Opera";
  else if (/SamsungBrowser\//.test(ua)) browser = "Samsung Internet";
  else if (/Firefox\/|FxiOS\//.test(ua)) browser = "Firefox";
  else if (/Chrome\/|CriOS\/|Chromium\//.test(ua)) browser = "Chrome";
  else if (/Safari\//.test(ua)) browser = "Safari";
  else if (/^(curl|Wget|node|undici|python)/i.test(ua)) browser = ua.split(/[/\s]/)[0];

  const parts = [os, browser].filter((p): p is string => Boolean(p));
  return parts.length > 0 ? parts.join(" · ") : "Unbekanntes Gerät";
}
