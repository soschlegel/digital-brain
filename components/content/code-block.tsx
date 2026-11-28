import type { CodeLine } from "@/components/git/highlight";

/**
 * Darstellung eines Codeblocks aus Markdown — mit Tokens (Farben von shiki,
 * hell inline, dunkel über `--shiki-dark`, siehe app/globals.css `.md-code`)
 * oder als reiner Text. Ohne Hooks: serverseitig und im Browser nutzbar.
 */
export function CodeBlockView({ code, lang, lines }: { code: string; lang: string | null; lines?: CodeLine[] | null }) {
  return (
    <pre
      className="md-code my-3 overflow-x-auto rounded-md border border-line bg-bg p-3 text-sm"
      data-testid="markdown-code"
      data-lang={lang ?? undefined}
      data-highlighted={lines ? "1" : "0"}
    >
      <code className="font-mono">
        {lines
          ? lines.map((line, i) => (
              <span key={i}>
                {line.map((t, j) => (
                  <span key={j} style={t.style}>
                    {t.content}
                  </span>
                ))}
                {i < lines.length - 1 ? "\n" : null}
              </span>
            ))
          : code}
      </code>
    </pre>
  );
}
