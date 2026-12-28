import Link from "next/link";

import { SelectableItem, SelectionProvider, SelectModeButton } from "@/components/content/bulk/selection";
import { TopicContentsHint } from "@/components/content/topic-contents";
import { InboxFilter, InboxMenuSection, InboxNewBadge } from "@/components/inbox/inbox-parts";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { PublicTopicNoticeAt } from "@/components/shares/public-topic-notice-at";
import { Badge } from "@/components/ui/badge";
import { Pager } from "@/components/ui/pager";
import { SectionHeader } from "@/components/ui/section-header";

import type { Actor, ProjectView } from "@/lib/access";
import { diagramHref } from "@/lib/content/links";
import type { MoveChoiceProject } from "@/lib/content/move-text";
import { countInTopics } from "@/lib/content/topic-counts";
import { pageDiagrams } from "@/lib/diagrams/service";
import { inboxStatesOf, inboxSummaryAt, type InboxStatus } from "@/lib/inbox/service";
import { withPage } from "@/lib/pages";
import { listMoveChoices } from "@/lib/places/choices";
import { openPublicShareCounts, publiclySharedTopicIds } from "@/lib/shares/service";

import { createDiagramAction } from "./actions";
import { CreateDiagramForm } from "./create-diagram-form";
import { DiagramCardActions } from "./diagram-card-actions";
import { ExcalidrawThumb } from "./excalidraw-thumb";
import { MermaidThumb } from "./mermaid-thumb";

const KIND_LABEL = { MERMAID: "Mermaid", EXCALIDRAW: "Excalidraw" } as const;

/** Orte, an die der Akteur Grafiken verschieben darf (mind. EDITOR, auch andere Projekte). */
async function moveChoices(actor: Actor): Promise<MoveChoiceProject[]> {
  return listMoveChoices(actor);
}

/**
 * Übersicht der Grafiken an EINEM Ort (Projekt ohne Topic bzw. Topic) als
 * Karten mit Vorschau. Rechte: Liste über lib/diagrams (mind. VIEWER);
 * Anlegen und Bearbeiten nur mit `canEdit` (die Dienste prüfen erneut).
 */
export async function DiagramOverview({
  actor,
  view,
  topicId,
  basePath,
  canEdit,
  inboxNew = false,
  page = 1,
}: {
  actor: Actor;
  view: ProjectView;
  topicId: string | null;
  /** Adresse dieser Übersicht, z. B. /projekte/x/grafiken. */
  basePath: string;
  canEdit: boolean;
  /** `?eingang=neu`: nur Neues, wirkt nur an einem Eingang. */
  inboxNew?: boolean;
  page?: number;
}) {
  const place = { projectId: view.project.id, topicId };
  // Eingang (lib/inbox): nur an Orten, die jemand als Schnelleingang führt; sonst bleibt die Übersicht, wie sie ist.
  const inbox = await inboxSummaryAt(actor, place);
  const showingNew = inbox !== null && inboxNew;
  const listed = await pageDiagrams(actor, place, { page, inbox: showingNew ? "new" : undefined });
  const diagrams = listed.items;
  const inboxStates = inbox ? await inboxStatesOf("diagram", diagrams.map((d) => d.id)) : new Map<string, InboxStatus>();
  const hrefNew = `${basePath}?eingang=neu`;
  const [targets, shareCounts, publicTopic] = canEdit
    ? await Promise.all([moveChoices(actor), openPublicShareCounts("DIAGRAM", diagrams.map((d) => d.id)), publiclySharedTopicIds([topicId]).then((s) => s.size > 0)])
    : [[], new Map<string, number>(), false];
  const inTopics = topicId || showingNew ? null : await countInTopics(view, "diagram");
  const dateFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });

  return (
    <section className="flex flex-col gap-4">
      <SelectionProvider kind="diagram" items={diagrams.map((d) => ({ type: "diagram", id: d.id, title: d.title }))} current={place} enabled={canEdit} inbox={inbox !== null} page={listed.page} pages={listed.pages}>
      <SectionHeader
        title="Grafiken"
        help="grafiken"
        select={<SelectModeButton />}
        create={
          canEdit
            ? {
                label: "+ Grafik",
                testId: "new-diagram",
                defaultOpen: diagrams.length === 0 && !showingNew && !inTopics?.total,
                panelClassName: "card mt-3 max-w-3xl",
                form: (
                  <div className="flex flex-col gap-3">
                    <PublicTopicNoticeAt topicId={topicId} />
                    <CreateDiagramForm action={createDiagramAction.bind(null, place)} />
                  </div>
                ),
              }
            : undefined
        }
      />
      {inbox && <InboxFilter newCount={inbox.newCounts.diagram} showingNew={showingNew} hrefNew={hrefNew} hrefAll={basePath} />}
      {diagrams.length === 0 ? (
        <p className="muted" data-testid="diagram-empty">
          {showingNew ? "Nichts Neues im Eingang — alles gesichtet oder einsortiert." : `Noch keine Grafiken${topicId ? " in diesem Topic" : " direkt am Projekt"}.`}
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="diagram-list">
          {diagrams.map((d) => (
            <SelectableItem key={d.id} item={{ type: "diagram", id: d.id, title: d.title }} placement="corner" className="card flex flex-col gap-2" testId="diagram-card">
              <Link href={`${basePath}/${d.id}`} className="block h-40 overflow-hidden rounded-md border border-line bg-bg p-2" aria-label={`${d.title} öffnen`}>
                {d.kind === "MERMAID" ? (
                  <MermaidThumb source={d.mermaidSource ?? ""} title={d.title} />
                ) : (
                  <ExcalidrawThumb diagramId={d.id} version={d.version} title={d.title} hasPreview={d.hasPreview} canEdit={canEdit} />
                )}
              </Link>
              <div className="flex items-start justify-between gap-2">
                <Link href={`${basePath}/${d.id}`} className="link font-medium break-words" data-testid="diagram-title">
                  {d.title}
                </Link>
                <span className="flex shrink-0 items-center gap-1.5">
                  {inboxStates.get(d.id) === "new" && <InboxNewBadge />}
                  <Badge tone="outline" size="sm">{KIND_LABEL[d.kind]}</Badge>
                </span>
              </div>
              <p className="text-xs text-muted">
                Version {d.version} · geändert {dateFmt.format(d.updatedAt)}
              </p>
              {canEdit && (
                <DiagramCardActions
                  diagramId={d.id}
                  title={d.title}
                  current={{ projectId: d.projectId, projectName: view.project.name, topicId: d.topicId }}
                  moveChoices={targets}
                  publicShares={shareCounts.get(d.id)}
                  publicTopic={publicTopic}
                >
                  <InboxMenuSection type="diagram" id={d.id} state={inboxStates.get(d.id)} canEdit={canEdit} />
                </DiagramCardActions>
              )}
            </SelectableItem>
          ))}
        </ul>
      )}
      <Pager page={listed} href={(p) => withPage(showingNew ? hrefNew : basePath, p)} />
      <TopicContentsHint contents={inTopics} kind="diagram" projectSlug={view.project.slug} href={(p) => diagramHref(p)} />
      </SelectionProvider>
      {/* Andere Tabs, Nutzer oder MCP ändern hier etwas → Liste neu laden. */}
      <LiveRefresh types={["diagram.created", "diagram.updated", "diagram.moved", "diagram.deleted"]} projectId={view.project.id} topicId={topicId} />
    </section>
  );
}
