import type { Metadata } from "next";

import { HelpLink } from "@/components/HelpLink";
import { TransferBoard, type ImportTarget } from "@/components/transfer/transfer-board";
import { atLeast, listVisibleProjects } from "@/lib/access";
import { requirePageActor } from "@/lib/auth/session";
import { dropTtlHours } from "@/lib/drops/config";
import { toDropDto } from "@/lib/drops/http";
import { getDropUsage, listDrops } from "@/lib/drops/service";
import { hiddenProjectIds } from "@/lib/navigation/hidden";
import { projectColorOf } from "@/lib/projects/colors";
import { projectIconOf } from "@/lib/projects/icons";
import { publiclySharedTopicIds } from "@/lib/shares/service";

export const metadata: Metadata = { title: "Transfer" };
export const dynamic = "force-dynamic";

/**
 * Transfer: Dateien und Texte zwischen den eigenen Geräten. Den Stand lädt
 * der Server; neue Einträge bringt der Echtzeitkanal (components/transfer).
 */
export default async function TransferPage() {
  const actor = await requirePageActor();
  const [drops, usage, projects, hidden] = await Promise.all([listDrops(actor), getDropUsage(actor), listVisibleProjects(actor), hiddenProjectIds(actor.userId)]);

  // Ziele für „In Projekt übernehmen“: nur Orte mit Schreibrecht (EDITOR; archivierte nie, Regel 7).
  const targets: ImportTarget[] = [];
  const shared = await publiclySharedTopicIds(projects.flatMap((v) => v.topics.map((t) => t.id)));
  for (const v of projects) {
    // Für die Ortswahl: Farbe, Symbol, „ausgeblendet“.
    const look = { projectName: v.project.name, color: projectColorOf(v.project), icon: projectIconOf(v.project), hidden: hidden.has(v.project.id) };
    if (atLeast(v.role, "EDITOR")) targets.push({ projectId: v.project.id, topicId: null, label: v.project.name, ...look });
    for (const t of v.topics) {
      if (atLeast(v.topicRoles.get(t.id) ?? "NONE", "EDITOR")) {
        targets.push({ projectId: v.project.id, topicId: t.id, label: `${v.project.name} / ${t.name}`, topicName: t.name, shared: shared.has(t.id), ...look });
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
