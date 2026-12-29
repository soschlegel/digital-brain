import Link from "next/link";

import { formatDateTime } from "@/components/labels";
import type { BuildInfo } from "@/lib/version";

/** Administration: welcher Stand läuft. Ohne Werte aus dem Image-Bau „lokaler Stand“. */
export function BuildSection({ version, build, className }: { version: string | null; build: BuildInfo; className: string }) {
  const local = !build.commit && !build.builtAt;
  return (
    <section id="version" className={className} data-testid="build-info">
      <h3 className="font-semibold">Laufende Version</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">Version</dt>
        <dd data-testid="build-version">{version ?? "unbekannt"}</dd>
        {local ? (
          <>
            <dt className="text-muted">Image</dt>
            <dd data-testid="build-local">lokaler Stand (ohne Angaben aus dem Image-Bau)</dd>
          </>
        ) : (
          <>
            <dt className="text-muted">Commit</dt>
            <dd data-testid="build-commit">{build.commit ? <code>{build.commit}</code> : "unbekannt"}</dd>
            <dt className="text-muted">Image gebaut</dt>
            <dd data-testid="build-time">{build.builtAt ? formatDateTime(build.builtAt) : "unbekannt"}</dd>
          </>
        )}
      </dl>
      <p className="muted">
        Was sich mit welcher Version geändert hat, steht unter{" "}
        <Link href="/neuigkeiten" className="link">
          Neuigkeiten
        </Link>
        .
      </p>
    </section>
  );
}
