/**
 * Anker für Überschriften einer gelesenen Notiz — dieselbe Regel nutzt die
 * Suche, um eine Fundstelle direkt anzuspringen (`…#abschnitt-…`). Der
 * Vorsatz hält die Kennungen von denen der App (Formularfelder usw.) fern.
 */
export function headingAnchor(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return `abschnitt-${slug || "x"}`;
}
