/**
 * Links in Transfer-Texten erkennen (rein, auch im Browser genutzt). Nur
 * http/https werden zu Links; alles andere bleibt Text. Der Text wird nie
 * als HTML eingesetzt — die Oberfläche rendert die Teile als Textknoten
 * bzw. <a>.
 */
export type TextPart = { kind: "text"; text: string } | { kind: "link"; text: string; href: string };

const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+/gi;
// Satzzeichen am Ende gehören meist nicht zur Adresse.
const TRAILING = /^[.,;:!?)\]}'"»“]$/;

function count(s: string, ch: string): number {
  return s.split(ch).length - 1;
}

export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    let raw = m[0];
    while (TRAILING.test(raw.slice(-1))) {
      // Schließende Klammer behalten, wenn die Adresse selbst eine öffnet (Wikipedia).
      if (raw.endsWith(")") && count(raw, "(") >= count(raw, ")")) break;
      raw = raw.slice(0, -1);
    }
    let href: string | null = null;
    try {
      const u = new URL(raw);
      if (u.protocol === "http:" || u.protocol === "https:") href = u.href;
    } catch {
      href = null;
    }
    if (!href) continue;
    if (start > last) parts.push({ kind: "text", text: text.slice(last, start) });
    parts.push({ kind: "link", text: raw, href });
    last = start + raw.length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}
