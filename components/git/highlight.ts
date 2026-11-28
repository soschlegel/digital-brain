/**
 * Syntaxhervorhebung (serverseitig, shiki). Liefert Tokens je Zeile mit
 * Farben für hell und dunkel (CSS-Variable `--shiki-dark`, umgeschaltet in
 * components/git/git.css). Große Dateien und unbekannte Sprachen bleiben
 * ohne Hervorhebung.
 */
import { codeLanguage, fileKind } from "@/lib/content/mime";

export type CodeToken = { content: string; style?: Record<string, string> };
export type CodeLine = CodeToken[];

/** Darüber keine Hervorhebung (Rechenzeit, Seitengröße). */
export const HIGHLIGHT_MAX_BYTES = 200 * 1024;
export const HIGHLIGHT_MAX_LINES = 5000;

type Highlighter = Awaited<ReturnType<typeof import("shiki")["createHighlighter"]>>;
const globalForShiki = globalThis as unknown as { __dbShiki?: Promise<Highlighter> };

function highlighter(): Promise<Highlighter> {
  if (!globalForShiki.__dbShiki) {
    globalForShiki.__dbShiki = import("shiki")
      .then((s) => s.createHighlighter({ themes: ["github-light", "github-dark"], langs: [] }))
      .catch((err) => {
        globalForShiki.__dbShiki = undefined;
        throw err;
      });
  }
  return globalForShiki.__dbShiki;
}

/** Sprache für shiki aus dem Dateinamen (null = keine Hervorhebung). */
export function languageFor(name: string): string | null {
  const kind = fileKind(name);
  if (kind === "markdown") return "markdown";
  return codeLanguage(name) ?? null;
}

function plainLines(text: string): CodeLine[] {
  return text.split("\n").map((l) => [{ content: l }]);
}

export async function highlightLines(text: string, fileName: string): Promise<{ lines: CodeLine[]; highlighted: boolean }> {
  const normalized = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const lang = languageFor(fileName);
  const lineCount = normalized.split("\n").length;
  if (!lang || text.length > HIGHLIGHT_MAX_BYTES || lineCount > HIGHLIGHT_MAX_LINES) return { lines: plainLines(normalized), highlighted: false };
  try {
    const hl = await highlighter();
    const shiki = await import("shiki");
    if (!hl.getLoadedLanguages().includes(lang)) {
      if (!(lang in shiki.bundledLanguages)) return { lines: plainLines(normalized), highlighted: false };
      await hl.loadLanguage(lang as keyof typeof shiki.bundledLanguages);
    }
    const res = hl.codeToTokens(normalized, { lang: lang as keyof typeof shiki.bundledLanguages, themes: { light: "github-light", dark: "github-dark" } });
    return {
      lines: res.tokens.map((line) => line.map((t) => ({ content: t.content, style: t.htmlStyle as Record<string, string> | undefined }))),
      highlighted: true,
    };
  } catch (err) {
    console.error("[git] Hervorhebung fehlgeschlagen:", err);
    return { lines: plainLines(normalized), highlighted: false };
  }
}
