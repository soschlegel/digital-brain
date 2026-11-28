import type { Metadata } from "next";

import { ComingSoon } from "@/components/coming-soon";
import { requirePageActor } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Transfer" };

/** PLATZHALTER — wird vom Bereich Transfer ersetzt. */
export default async function TransferPage() {
  await requirePageActor();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Transfer</h1>
      <ComingSoon title="Dateien und Texte zwischen Geräten">
        <p className="muted">Hier abgelegte Dateien und Texte erscheinen sofort auf deinen anderen angemeldeten Geräten.</p>
      </ComingSoon>
    </div>
  );
}
