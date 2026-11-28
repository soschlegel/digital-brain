import { formatReleaseDate, type Release } from "@/lib/release-notes";

import { RichLine } from "./rich-line";

/**
 * Releases als Liste, neueste zuerst. Betreiberhinweise („Für den Betrieb“)
 * erscheinen nur mit `showOps` (Admins) und sind eigens gekennzeichnet.
 */
export function ReleaseList({ releases, showOps }: { releases: Release[]; showOps: boolean }) {
  return (
    <ol className="flex flex-col gap-6" data-testid="release-list">
      {releases.map((r) => (
        <li key={r.id} data-testid="release" data-release={r.id}>
          <h2 className="text-lg font-semibold">{r.title}</h2>
          <p className="text-xs text-muted">{formatReleaseDate(r.date)}</p>
          {r.intro.map((p) => (
            <p key={p} className="mt-2 text-sm">
              <RichLine text={p} />
            </p>
          ))}
          {r.items.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {r.items.map((it, i) => (
                <li key={i}>
                  <RichLine text={it} />
                </li>
              ))}
            </ul>
          )}
          {showOps && r.ops.length > 0 && (
            <div className="mt-3 rounded-md border border-line bg-bg p-3 text-sm" data-testid="release-ops">
              <p className="font-medium">Für den Betrieb (nur für Admins sichtbar)</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {r.ops.map((it, i) => (
                  <li key={i}>
                    <RichLine text={it} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
