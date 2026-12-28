import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { MoreMenu } from "@/components/content/more-menu";
import { Similar } from "@/components/content/similar";
import { UsedIn } from "@/components/content/used-in";
import { InboxMenuSection } from "@/components/inbox/inbox-parts";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { offersSharing, PublicShareBadge, PublicShareMenuSection, PublicShareOffHint } from "@/components/shares/share-badge";
import { PublicTopicNotice } from "@/components/shares/public-topic-notice";
import { DETAIL_TITLE } from "@/components/ui/section-header";
import type { Actor } from "@/lib/access";
import { referenceMarkdown } from "@/lib/content/reference-parse";
import { getDiagram, getDiagramVersion, type DiagramVersionDetail } from "@/lib/diagrams/service";
import { NotFoundError } from "@/lib/errors";
import { inboxStatesOf } from "@/lib/inbox/service";
import { prisma } from "@/lib/prisma";
import { publicShareHeader } from "@/lib/shares/service";

import { DiagramWorkspace } from "./diagram-workspace";

const KIND_LABEL = { MERMAID: "Mermaid", EXCALIDRAW: "Excalidraw" } as const;

function positiveInt(v: string | string[] | undefined): number | null {
  if (typeof v !== "string" || !/^\d{1,9}$/.test(v)) return null;
  const n = Number(v);
  return n >= 1 ? n : null;
}

/**
 * Seite einer Grafik (Editor bzw. Ansicht). Rechte über lib/diagrams
 * (mind. VIEWER, sonst 404). Liegt die Grafik an einem anderen Ort des
 * Projekts (verschoben), wird dorthin umgeleitet.
 */
export async function DiagramDetail({
  actor,
  projectId,
  projectSlug,
  topic,
  diagramId,
  searchParams,
}: {
  actor: Actor;
  projectId: string;
  projectSlug: string;
  /** Topic der aufgerufenen Adresse; null = Grafiken am Projekt. */
  topic: { id: string; slug: string } | null;
  diagramId: string;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  let diagram;
  try {
    diagram = await getDiagram(actor, decodeURIComponent(diagramId));
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  if (diagram.projectId !== projectId) notFound();
  const topicId = topic?.id ?? null;
  if (diagram.topicId !== topicId) {
    const actual = diagram.topicId ? await prisma.topic.findUnique({ where: { id: diagram.topicId }, select: { slug: true } }) : null;
    redirect(actual ? `/projekte/${projectSlug}/topics/${actual.slug}/grafiken/${diagram.id}` : `/projekte/${projectSlug}/grafiken/${diagram.id}`);
  }

  const [inboxState, share] = await Promise.all([
    diagram.canEdit ? inboxStatesOf("diagram", [diagram.id]).then((m) => m.get(diagram.id)) : undefined,
    publicShareHeader(actor, "DIAGRAM", diagram.id, diagram.canEdit),
  ]);
  const sharing = share.offHint || (share.badge !== null && offersSharing(share.badge));

  const detailBase = topic ? `/projekte/${projectSlug}/topics/${topic.slug}/grafiken` : `/projekte/${projectSlug}/grafiken`;
  const detailPath = `${detailBase}/${diagram.id}`;

  const wantedVersion = positiveInt(searchParams.version);
  let viewing: DiagramVersionDetail | null = null;
  if (wantedVersion !== null && wantedVersion !== diagram.version) {
    try {
      viewing = await getDiagramVersion(actor, diagram.id, wantedVersion);
    } catch (err) {
      if (err instanceof NotFoundError) notFound();
      throw err;
    }
  }
  const restoredVersion = positiveInt(searchParams.wiederhergestellt);
  // Nur-Lese-Ansicht des aktuellen Stands: Änderungen von anderswo direkt
  // zeigen (Editor neu aufbauen). Im Editor wird nie überschrieben — dort
  // zeigt der Editor selbst einen Hinweis (remote-change.tsx).
  const liveView = !diagram.canEdit && !viewing;

  return (
    // data-compact-head: am Handy ohne Rollen-Etikett im Orts-Kopf („nur lesen“ steht unten in der Zeile zum Stand).
    <div className="flex flex-col gap-4" data-compact-head>
      <div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted">
            <Link href={detailBase} className="hover:underline">
              Grafiken
            </Link>
          </p>
          {/* „Mehr“ nur mit Inhalt (Eingang, Teilen): Umbenennen, Verschieben und Löschen stehen auf der Karte in der Übersicht. */}
          {(inboxState || sharing) && (
            <MoreMenu>
              <PublicShareMenuSection badge={share.badge} kind="DIAGRAM" id={diagram.id} />
              <PublicShareOffHint show={share.offHint} />
              <InboxMenuSection type="diagram" id={diagram.id} state={inboxState} canEdit={diagram.canEdit} />
            </MoreMenu>
          )}
        </div>
        <h2 className={`${DETAIL_TITLE} [overflow-wrap:anywhere]`} data-testid="diagram-heading">
          {diagram.title}
        </h2>
        <p className="text-xs text-muted">
          {KIND_LABEL[diagram.kind]} · Version {diagram.version}
          {diagram.canEdit ? "" : " · nur lesen"}
        </p>
        <div className="mt-1 empty:hidden">
          <PublicShareBadge badge={share.badge} kind="DIAGRAM" id={diagram.id} />
        </div>
      </div>
      <DiagramWorkspace
        // Neu aufbauen, wenn eine andere Version gezeigt oder wiederhergestellt wurde.
        key={`${diagram.id}:${viewing?.version ?? "aktuell"}:${restoredVersion ?? ""}:${liveView ? diagram.version : ""}`}
        diagramId={diagram.id}
        title={diagram.title}
        kind={diagram.kind}
        content={viewing ? viewing.content : diagram.content}
        currentVersion={diagram.version}
        canEdit={diagram.canEdit}
        hasPreview={diagram.hasPreview}
        viewing={
          viewing
            ? { version: viewing.version, createdAt: viewing.createdAt.toISOString(), author: viewing.author ? viewing.author.name || viewing.author.email : null }
            : null
        }
        detailPath={detailPath}
        restoredVersion={restoredVersion}
        notice={diagram.canEdit && share.badge?.viaTopic ? <PublicTopicNotice edit /> : null}
      />
      <UsedIn actor={actor} target={{ type: "DIAGRAM", id: diagram.id }} copy={{ markdown: referenceMarkdown({ type: "DIAGRAM", id: diagram.id, title: diagram.title }) }} />
      {/* Nachgeladen: hält die Seite nicht auf (eigener Bereich innerhalb der Seite, notFound() bleibt 404). */}
      <Suspense fallback={null}>
        <Similar actor={actor} type="DIAGRAM" id={diagram.id} />
      </Suspense>
      {(liveView || viewing) && (
        // Ältere Version ansehen: Kopf und Versionsliste aktuell halten, Umzug/Löschen folgen.
        <LiveRefresh types={["diagram.updated", "diagram.moved", "diagram.deleted"]} ids={[diagram.id]} />
      )}
    </div>
  );
}

