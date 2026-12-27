import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { HelpLink } from "@/components/HelpLink";
import { ShareList } from "@/components/shares/share-list";
import { requirePageActor } from "@/lib/auth/session";
import { listMyPublicShares } from "@/lib/shares/service";
import { isPublicSharingEnabled } from "@/lib/shares/settings";

export const metadata: Metadata = { title: "Freigaben" };

/**
 * Freigaben (Hauptmenü): alle eigenen aktiven öffentlichen Links mit Adresse,
 * QR-Code und Widerrufen (docs/komponenten/teilen-links.md#oberfläche).
 * Ausgeschaltet → 404 (Funktion unsichtbar). Die Adresse liefert der Dienst
 * nur dem Ersteller (Regel 8 in lib/access).
 */
export default async function SharesPage() {
  const actor = await requirePageActor();
  if (!(await isPublicSharingEnabled())) notFound();
  const items = await listMyPublicShares(actor);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Freigaben</h1>
          <HelpLink to="freigaben" />
        </div>
        <p className="muted">
          Deine aktiven öffentlichen Links: Wer die Adresse hat, kann den Inhalt ohne Konto lesen. Neue Links legst du am Inhalt an (Menü
          „Mehr“ → „Öffentlich teilen …“), für ein ganzes Topic unter dessen Einstellungen.
        </p>
      </div>
      <ShareList items={items} showContent empty="Du hast zurzeit keine aktiven öffentlichen Links." />
    </div>
  );
}
