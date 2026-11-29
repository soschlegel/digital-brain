/**
 * Aufbereitung der Anwender-Hilfe (docs/anwender/*.md) — reine Funktionen.
 *
 * Gerendert wird später mit der vorhandenen, abgesicherten Markdown-Komponente
 * (components/content/markdown.tsx: kein rohes HTML, rehype-sanitize). Hier
 * wird nur vorbereitet, was diese Komponente nicht kann:
 *
 * - Der Text wird an den Überschriften in Teile zerlegt, damit jede
 *   Überschrift einen stabilen Anker (`id`) bekommt.
 * - Querverweise zwischen Themen stehen als `[Text](05-notizen.md#anker)` in
 *   den Dateien (so funktionieren sie auch auf GitHub) und werden in
 *   Adressen der App (`/hilfe/notizen#anker`) umgeschrieben.
 * - Titel und Kurzbeschreibung (erster Absatz) für die Themenliste.
 * - Bilder (Screenshots) nur aus dem festen Ordner `public/hilfe-bilder/`.
 */

/** Dateiname eines Hilfethemas: `05-notizen.md` → Nummer 05, Kennung `notizen`. */
export const HELP_FILE = /^(\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;

/**
 * Bilder der Hilfe stehen als `![Alt](../../public/hilfe-bilder/name.png)` in
 * den Dateien: So zeigt sie auch GitHub an, und die App liefert sie als
 * statische Datei unter `/hilfe-bilder/name.png` selbst aus (Ordner `public/`
 * liegt im Image). Nur PNG mit einfachem Namen aus genau diesem Ordner —
 * fremde Adressen oder andere Pfade gibt die Hilfe nie als Bild aus.
 */
const HELP_IMAGE = /^\.\.\/\.\.\/public\/hilfe-bilder\/([a-z0-9]+(?:-[a-z0-9]+)*\.png)$/;

/** Bildquelle einer Hilfedatei → Adresse in der App; alles andere → null (Bild entfällt). */
export function helpImageSrc(target: string): string | null {
  const m = HELP_IMAGE.exec(target.trim());
  return m ? `/hilfe-bilder/${m[1]}` : null;
}

/**
 * Zustand für Codezäune (```): ein Zaun endet erst mit mindestens ebenso
 * vielen Backticks, so dass ein Zaun aus vier Backticks dreifache zeigen kann.
 */
function makeFence() {
  let open = 0;
  return (line: string): boolean => {
    const m = /^(`{3,})/.exec(line);
    if (m) {
      if (open === 0) open = m[1].length;
      else if (m[1].length >= open && line.trim() === m[1]) open = 0;
    }
    return open > 0;
  };
}

const HEADING = /^(#{1,4})\s+(.+?)\s*#*\s*$/;
const SAFE_HASH = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Anker aus einer Überschrift: „Wie wird gesucht?“ wird `wie-wird-gesucht`. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Auszeichnung entfernen (Anker, Titel, Kurzbeschreibung). */
export function plainText(md: string): string {
  return md
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*\s][^*]*)\*/g, "$1")
    .replace(/\\([\\`*_[\]()#>|-])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export type HelpPart =
  | { type: "heading"; level: 2 | 3 | 4; id: string; text: string }
  | { type: "markdown"; text: string };

export type HelpDoc = {
  /** Text der ersten Überschrift `# …`. */
  title: string;
  /** Erster Absatz als Klartext — Kurzbeschreibung in der Themenliste. */
  summary: string;
  parts: HelpPart[];
};

/**
 * Hilfetext in Teile zerlegen. Überschriften in Codeblöcken zählen nicht.
 * Gleiche Überschriften bekommen `-2`, `-3` … angehängt.
 */
export function parseHelp(source: string): HelpDoc {
  const lines = source.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "").split("\n");
  const parts: HelpPart[] = [];
  const ids = new Map<string, number>();
  let title = "Hilfe";
  let titleSeen = false;
  let buf: string[] = [];
  const inFence = makeFence();
  const flush = () => {
    const text = buf.join("\n").trim();
    if (text) parts.push({ type: "markdown", text });
    buf = [];
  };
  for (const line of lines) {
    const fenced = inFence(line);
    const h = !fenced ? HEADING.exec(line) : null;
    if (!h) {
      buf.push(line);
      continue;
    }
    const level = h[1].length;
    const text = plainText(h[2]);
    if (level === 1 && !titleSeen) {
      titleSeen = true;
      title = text;
      continue;
    }
    flush();
    const base = slugify(text) || "abschnitt";
    const n = (ids.get(base) ?? 0) + 1;
    ids.set(base, n);
    parts.push({ type: "heading", level: Math.max(2, level) as 2 | 3 | 4, id: n === 1 ? base : `${base}-${n}`, text });
  }
  flush();
  const first = parts.find((p) => p.type === "markdown");
  const summary = first && first.type === "markdown" ? plainText(first.text.split(/\n\s*\n/)[0]) : "";
  return { title, summary, parts };
}

/** Alle Anker (Überschriften) eines Themas. */
export function headingIds(doc: HelpDoc): string[] {
  return doc.parts.flatMap((p) => (p.type === "heading" ? [p.id] : []));
}

const LINK = /\]\(([^)\s]*)\)/g;
const HELP_REF = /^(?:\.\/)?(\d{2}-[a-z0-9-]+\.md)(?:#(.*))?$/;

export type HelpTarget = { slug: string; hash: string | null };

/** `05-notizen.md#anker` → Thema und Anker; sonst null. */
export function parseHelpRef(target: string): HelpTarget | null {
  const m = HELP_REF.exec(target.trim());
  if (!m) return null;
  const file = HELP_FILE.exec(m[1]);
  if (!file) return null;
  const hash = m[2] ?? null;
  if (hash !== null && !SAFE_HASH.test(hash)) return null;
  return { slug: file[2], hash };
}

/**
 * Verweise auf andere Hilfedateien in Adressen der App umschreiben.
 * Codeblöcke bleiben unverändert. Ungültige Verweise auf Hilfedateien
 * (z. B. mit unerlaubten Zeichen im Anker) werden zu `#`, damit nie ein
 * fremdes Ziel entsteht.
 */
export function rewriteHelpLinks(md: string): string {
  const inFence = makeFence();
  return md
    .split("\n")
    .map((line) => {
      if (inFence(line)) return line;
      return line.replace(LINK, (whole, target: string) => {
        if (!/\.md(#|$)/.test(target)) return whole;
        const ref = parseHelpRef(target);
        return ref ? `](/hilfe/${ref.slug}${ref.hash ? `#${ref.hash}` : ""})` : "](#)";
      });
    })
    .join("\n");
}

/** Alle Link-Ziele einer Hilfedatei (für Tests: zeigen sie ins Leere?). */
export function collectLinkTargets(source: string): string[] {
  const out: string[] = [];
  const inFence = makeFence();
  for (const line of source.split(/\r?\n/)) {
    if (inFence(line)) continue;
    for (const m of line.matchAll(LINK)) out.push(m[1]);
  }
  return out;
}
