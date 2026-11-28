import type { Metadata } from "next";

import { HelpLink } from "@/components/HelpLink";
import { TransferBoard, type ImportTarget } from "@/components/transfer/transfer-board";
import { atLeast, listVisibleProjects } from "@/lib/access";
import { requirePageActor } from "@/lib/auth/session";
import { dropTtlHours } from "@/lib/drops/config";
import { toDropDto } from "@/lib/drops/http";
import { getDropUsage, listDrops } from "@/lib/drops/service";

export const metadata: Metadata = { title: "Transfer" };
export const dynamic = "force-dynamic";

/**
 * Transfer: Dateien und Texte zwischen den eigenen Geräten. Den Stand lädt
 * der Server; neue Einträge bringt der Echtzeitkanal (components/transfer).
 */
export default async function TransferPage() {
  const actor = await requirePageActor();
  const [drops, usage, projects] = await Promise.all([listDrops(actor), getDropUsage(actor), listVisibleProjects(actor)]);

  // Ziele für „In Projekt übernehmen“: nur Orte mit Schreibrecht (EDITOR).
  const targets: ImportTarget[] = [];
  for (const v of projects) {
    if (atLeast(v.role, "EDITOR")) targets.push({ projectId: v.project.id, topicId: null, label: v.project.name });
    for (const t of v.topics) {
      if (atLeast(v.topicRoles.get(t.id) ?? "NONE", "EDITOR")) {
        targets.push({ projectId: v.project.id, topicId: t.id, label: `${v.project.name} / ${t.name}` });
      }
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Transfer</h1>
          <HelpLink to="transfer" />
        </div>
        <p className="muted">
          Dateien und Texte zwischen deinen Geräten: hier ablegen, auf dem anderen Gerät sofort herunterladen, kopieren oder herausziehen. Einträge
          verschwinden nach {dropTtlHours().toLocaleString("de-DE")} Stunden.
        </p>
      </div>
      <TransferBoard initialDrops={drops.map(toDropDto)} initialUsage={usage} targets={targets} />
    </div>
  );
}
