import type { Metadata } from "next";

import { ReleaseList } from "@/components/release-notes/release-list";
import { FORM_WIDTH } from "@/components/ui/page-width";
import { canAdministrate } from "@/lib/access";
import { requirePageActor } from "@/lib/auth/session";
import { releaseNotes } from "@/lib/release-notes-data";
import { appVersion } from "@/lib/version";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Neuigkeiten" };

/**
 * Neuigkeiten: alle Releases aus CHANGELOG.md, neueste zuerst. Die Hinweise
 * „Für den Betrieb“ sehen nur Admins (docs/komponenten/hilfe.md).
 */
export default async function NewsPage() {
  const actor = await requirePageActor();
  const releases = releaseNotes();
  const version = appVersion();
  return (
    <div className={`${FORM_WIDTH} flex flex-col gap-6`}>
      <div>
        <h1 className="text-2xl font-semibold">Neuigkeiten</h1>
        <p className="muted mt-1">Was sich mit den neuen Versionen von Digital Brain geändert hat — das Neueste zuerst.</p>
        {version && (
          <p className="mt-1 text-sm" data-testid="news-version">
            Du nutzt Version <strong className="font-medium">{version}</strong>.
          </p>
        )}
      </div>
      {releases.length === 0 ? <p className="muted">Noch keine Neuigkeiten.</p> : <ReleaseList releases={releases} showOps={canAdministrate(actor)} />}
    </div>
  );
}
