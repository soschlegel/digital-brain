import { Fragment } from "react";

/** `Code` in Backticks als <code> darstellen, sonst Text (nie HTML). */
function CodeBits({ text }: { text: string }) {
  const bits = text.split(/(`[^`]+`)/g);
  return (
    <>
      {bits.map((b, i) =>
        b.length > 2 && b.startsWith("`") && b.endsWith("`") ? (
          <code key={i} className="rounded bg-bg px-1 py-0.5 font-mono text-[0.9em]">
            {b.slice(1, -1)}
          </code>
        ) : (
          <Fragment key={i}>{b}</Fragment>
        ),
      )}
    </>
  );
}

/**
 * Eine Zeile der Release-Notizen: `**fett**` und `Code` in Backticks, sonst
 * reiner Text (nie HTML). Die Einträge in CHANGELOG.md heben Namen von
 * Knöpfen und die Art der Änderung fett hervor — ohne diese Umsetzung
 * stünden die Sternchen wörtlich in „Neuigkeiten“.
 */
export function RichLine({ text }: { text: string }) {
  // Erst nach Fettschrift teilen; Backticks bleiben dabei unangetastet,
  // damit `**` innerhalb von Code nicht als Fettschrift gilt.
  const bits = text.split(/(`[^`]+`|\*\*[^*\n]+?\*\*)/g);
  return (
    <>
      {bits.map((b, i) =>
        b.length > 4 && b.startsWith("**") && b.endsWith("**") ? (
          <strong key={i} className="font-semibold">
            <CodeBits text={b.slice(2, -2)} />
          </strong>
        ) : (
          <CodeBits key={i} text={b} />
        ),
      )}
    </>
  );
}
