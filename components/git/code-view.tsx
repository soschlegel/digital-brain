import "./git.css";

import { highlightLines } from "./highlight";

/** Zeilenbereich aus `?zeilen=10-42` bzw. `?zeilen=7`. */
export function parseLineRange(v: string | undefined): { start: number; end: number } | null {
  const m = /^(\d{1,7})(?:-(\d{1,7}))?$/.exec(v ?? "");
  if (!m) return null;
  const start = Number(m[1]);
  const end = m[2] ? Number(m[2]) : start;
  return start > 0 && end >= start ? { start, end } : null;
}

/** Quelltext mit Zeilennummern (Sprungmarken #L<n>) und optional hervorgehobenem Bereich. */
export async function CodeView({
  text,
  fileName,
  highlight,
  anchorPrefix = "",
}: {
  text: string;
  fileName: string;
  highlight?: { start: number; end: number } | null;
  /** Mehrere Ansichten auf einer Seite (ABAP-Objekt): eindeutige Sprungmarken `<präfix>L<n>`. */
  anchorPrefix?: string;
}) {
  const { lines, highlighted } = await highlightLines(text, fileName);
  return (
    <div className="overflow-x-auto rounded-md border border-line bg-surface" data-testid="code-view" data-highlighted={highlighted ? "1" : "0"}>
      <table className="git-code">
        <tbody>
          {lines.map((tokens, i) => {
            const n = i + 1;
            const hl = highlight && n >= highlight.start && n <= highlight.end;
            return (
              <tr key={n} id={`${anchorPrefix}L${n}`} className={hl ? "hl" : undefined} data-line={n}>
                <td className="ln">
                  <a href={`#${anchorPrefix}L${n}`}>{n}</a>
                </td>
                <td className="src">
                  {tokens.map((t, j) => (
                    <span key={j} style={t.style}>
                      {t.content}
                    </span>
                  ))}
                  {tokens.length === 0 || (tokens.length === 1 && tokens[0].content === "") ? "​" : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Unified-Diff einer Datei mit farbigen Zeilen. */
export function DiffView({ patch }: { patch: string }) {
  const lines = patch.split("\n");
  const start = lines.findIndex((l) => l.startsWith("@@"));
  const body = start >= 0 ? lines.slice(start) : lines.filter((l) => !/^(index |--- |\+\+\+ |new file mode|deleted file mode|old mode|new mode)/.test(l));
  return (
    <div className="overflow-x-auto">
      <table className="git-code git-diff">
        <tbody>
          {body.map((l, i) => {
            const cls = l.startsWith("@@") ? "hunk" : l.startsWith("+") ? "add" : l.startsWith("-") ? "del" : undefined;
            return (
              <tr key={i} className={cls}>
                <td className="src px-2">{l || "​"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
