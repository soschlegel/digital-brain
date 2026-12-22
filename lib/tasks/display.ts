/**
 * Anzeige einer Aufgabe in Listen (rein, ohne Abhängigkeiten).
 *
 * Relative Zeitwörter veralten: „Schornsteinfeger anrufen morgen“ hieße am
 * Folgetag noch „morgen“, obwohl das Datum längst heute ist. Listen zeigen
 * die Fälligkeit ohnehin als Datum daneben — deshalb fällt dort die erkannte
 * Zeitangabe (`dueText`) aus dem angezeigten Text. Der Notiztext bleibt
 * unverändert. Nur wenn die Fundstelle eindeutig ist (genau einmal im Text);
 * sonst bleibt der Text, wie er ist.
 */

/** Füllwörter, die ohne die Zeitangabe allein am Rand stünden („… bis“). */
const DANGLING = /^(?:am|um|ab|bis|von|vom|zum|den|dann|noch|spätestens)$/i;

export function taskDisplayText(t: { text: string; dueDate: string | null; dueText: string | null }): string {
  const { text, dueDate, dueText } = t;
  if (!dueDate || !dueText || !dueText.trim()) return text;
  const at = text.indexOf(dueText);
  if (at < 0 || text.indexOf(dueText, at + 1) >= 0) return text;
  let left = text.slice(0, at).replace(/[\s,;:–—-]+$/u, "");
  let right = text.slice(at + dueText.length).replace(/^[\s,;:–—.-]+/u, "");
  // „(bis 31.12.)“ → keine leeren Klammern stehen lassen.
  if (left.endsWith("(") && right.startsWith(")")) {
    left = left.slice(0, -1).replace(/\s+$/u, "");
    right = right.slice(1).replace(/^[\s,;:–—.-]+/u, "");
  }
  const words = left.split(/\s+/u);
  if (words.length > 1 && DANGLING.test(words[words.length - 1]!)) left = words.slice(0, -1).join(" ");
  const out = [left, right].filter(Boolean).join(" ").trim();
  // Bestand die Zeile nur aus der Zeitangabe, bleibt sie stehen.
  return /[\p{L}\p{N}]/u.test(out) ? out : text;
}
