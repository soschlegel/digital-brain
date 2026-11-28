import { highlightCode } from "@/components/git/highlight";

import { CodeBlockView } from "./code-block";

/** Codeblock einer gerenderten Notiz — serverseitig mit shiki hervorgehoben (nur in Server-Komponenten verwenden). */
export async function ServerCodeBlock({ code, lang }: { code: string; lang: string | null }) {
  const { lines, highlighted } = await highlightCode(code, lang);
  return <CodeBlockView code={code} lang={lang} lines={highlighted ? lines : null} />;
}

/** `renderCode` für <Markdown> auf Server-Seiten. */
export function serverCodeRenderer(code: string, lang: string | null) {
  return <ServerCodeBlock code={code} lang={lang} />;
}
