/**
 * Öffentliche Links eines Orts auf der Mitglieder-Seite (Verwalter) — dort,
 * wo entschieden wird, wer etwas sehen darf. Unsichtbar, solange die
 * Funktion ausgeschaltet ist. Rechte prüft `listPlacePublicShares`.
 */
import { HelpLink } from "@/components/HelpLink";
import type { Actor } from "@/lib/access";
import { listPlacePublicShares } from "@/lib/shares/service";
import { isPublicSharingEnabled } from "@/lib/shares/settings";

import { ShareList } from "./share-list";

export async function PlacePublicShares({ actor, projectId, topicId }: { actor: Actor; projectId: string; topicId: string | null }) {
  if (!(await isPublicSharingEnabled())) return null;
  const items = await listPlacePublicShares(actor, { projectId, topicId });
  return (
    <section className="flex flex-col gap-3" data-testid="place-public-shares">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Öffentliche Links {topicId ? "in diesem Topic" : "direkt am Projekt"}</h2>
        <HelpLink to="freigaben" compact />
      </div>
      <p className="text-sm muted">Aktive Links auf Inhalte dieses Orts{topicId ? " oder das ganze Topic" : ""} — lesbar für jeden, der die Adresse hat.</p>
      <ShareList items={items} showContent empty="Keine aktiven öffentlichen Links." />
    </section>
  );
}
