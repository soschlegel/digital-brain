import { Fragment } from "react";

/** `Code` in Backticks als <code> darstellen, sonst Text (nie HTML). */
export function RichLine({ text }: { text: string }) {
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
