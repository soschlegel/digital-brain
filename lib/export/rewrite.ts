/**
 * Interne Verweise einer Notiz für den Export umschreiben — rein.
 * Tests: tests/export/rewrite.test.ts.
 *
 * Erkannt wird mit dem Parser der Verweise (lib/content/reference-parse.ts,
 * findReferenceSpans) — dieselben Adressen wie „Verwendet in“, Codeblöcke
 * und Inline-Code bleiben unberührt. Liegt das Ziel im Archiv, wird die
 * Adresse zu einem relativen Pfad innerhalb des ZIP (bzw. bei Links zur
 * gespeicherten Web-Adresse); sonst bleibt sie unverändert und zählt als
 * „nicht aufgelöst“ (README des Exports).
 */
import { findReferenceSpans, type ContentReference, type ReferenceParseOptions } from "@/lib/content/reference-parse";

import { markdownUrl, relativeHref } from "./names";

/** Ziel eines Verweises: Pfad im ZIP oder externe Adresse (Link); null = nicht im Export. */
export type ExportTarget = { zipPath: string } | { externalUrl: string } | null;

export type RewriteResult = { text: string; rewritten: number; unresolved: number };

export function rewriteReferences(
  markdown: string,
  fromPath: string,
  resolve: (ref: ContentReference, rawUrl: string) => ExportTarget,
  opts: ReferenceParseOptions = {},
): RewriteResult {
  const text = markdown.replace(/\r\n?/g, "\n");
  const spans = findReferenceSpans(text, opts);
  let out = "";
  let last = 0;
  let rewritten = 0;
  let unresolved = 0;
  for (const span of spans) {
    const raw = text.slice(span.start, span.end);
    const target = resolve({ type: span.type, id: span.id }, raw);
    if (!target) {
      unresolved++;
      continue;
    }
    const href = "zipPath" in target ? relativeHref(fromPath, target.zipPath) : markdownUrl(target.externalUrl);
    out += text.slice(last, span.start) + href;
    last = span.end;
    rewritten++;
  }
  out += text.slice(last);
  return { text: out, rewritten, unresolved };
}
