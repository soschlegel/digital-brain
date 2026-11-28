import type { Metadata } from "next";

import { ComingSoon } from "@/components/coming-soon";
import { requirePageActor } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Suche" };

/** PLATZHALTER — wird vom Bereich RAG ersetzt (Filter über lib/access readableScope/readableWhere). */
export default async function SearchPage() {
  await requirePageActor();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Suche</h1>
      <ComingSoon title="Semantische Suche">
        <p className="muted">Suche über Notizen, Dateien, Grafiken und Repos — nach Bedeutung und Wortlaut.</p>
      </ComingSoon>
    </div>
  );
}
