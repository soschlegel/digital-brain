import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { HelpLink } from "@/components/HelpLink";
import { ShareList } from "@/components/shares/share-list";
import { requirePageActor } from "@/lib/auth/session";
import { listMyPublicShares } from "@/lib/shares/service";
import { isPublicSharingEnabled } from "@/lib/shares/settings";

export const metadata: Metadata = { title: "Geteilte Links" };

/** Alle eigenen aktiven öffentlichen Links mit Widerrufen; ausgeschaltet → 404 (Funktion unsichtbar). */
export default async function SharedLinksPage() {
  const actor = await requirePageActor();
  if (!(await isPublicSharingEnabled())) notFound();
  const items = await listMyPublicShares(actor);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Geteilte Links</h1>
          <HelpLink to="geteilteLinks" />
        </div>
        <p className="muted">
          Deine aktiven öffentlichen Links: Wer die Adresse hat, kann den Inhalt ohne Konto lesen. Die Adressen selbst kennt die App nicht mehr — wer
          einen Link verloren hat, legt am Inhalt einen neuen an und widerruft den alten.
        </p>
      </div>
      <ShareList items={items} showContent empty="Du hast zurzeit keine aktiven öffentlichen Links." />
    </div>
  );
}
