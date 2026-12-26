import Link from "next/link";

import { SelectableItem, SelectionProvider, SelectModeButton } from "@/components/content/bulk/selection";
import { TopicContentsHint } from "@/components/content/topic-contents";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { Pager } from "@/components/ui/pager";
import { SectionHeader } from "@/components/ui/section-header";

import type { Actor, ProjectView } from "@/lib/access";
import { diagramHref } from "@/lib/content/links";
import type { MoveChoiceProject } from "@/lib/content/move-text";
import { countInTopics } from "@/lib/content/topic-counts";
import { pageDiagrams } from "@/lib/diagrams/service";
import { withPage } from "@/lib/pages";
import { listMoveChoices } from "@/lib/places/choices";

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
  page = 1,
}: {
  actor: Actor;
  view: ProjectView;
  topicId: string | null;
  /** Adresse dieser Übersicht, z. B. /projekte/x/grafiken. */
  basePath: string;
  canEdit: boolean;
  page?: number;
}) {
  const listed = await pageDiagrams(actor, { projectId: view.project.id, topicId }, { page });
  const diagrams = listed.items;
  const targets = canEdit ? await moveChoices(actor) : [];
  const inTopics = topicId ? null : await countInTopics(view, "diagram");
  const dateFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });

  return (
    <section className="flex flex-col gap-4">
      <SelectionProvider kind="diagram" items={diagrams.map((d) => ({ type: "diagram", id: d.id, title: d.title }))} current={{ projectId: view.project.id, topicId }} enabled={canEdit} page={listed.page} pages={listed.pages}>
      <SectionHeader
        title="Grafiken"
        help="grafiken"
        select={<SelectModeButton />}
        create={
          canEdit
            ? {
                label: "+ Grafik",
                testId: "new-diagram",
                defaultOpen: diagrams.length === 0 && !inTopics?.total,
                panelClassName: "card mt-3 max-w-3xl",
                form: <CreateDiagramForm action={createDiagramAction.bind(null, { projectId: view.project.id, topicId })} />,
              }
            : undefined
        }
      />
      {diagrams.length === 0 ? (
        <p className="muted" data-testid="diagram-empty">
          Noch keine Grafiken{topicId ? " in diesem Topic" : " direkt am Projekt"}.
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
                <span className="shrink-0 rounded bg-accent-50 px-1.5 py-0.5 text-xs text-accent-700">{KIND_LABEL[d.kind]}</span>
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
                />
              )}
            </SelectableItem>
          ))}
        </ul>
      )}
      <Pager page={listed} href={(p) => withPage(basePath, p)} />
      <TopicContentsHint contents={inTopics} kind="diagram" projectSlug={view.project.slug} href={(p) => diagramHref(p)} />
      </SelectionProvider>
      {/* Andere Tabs, Nutzer oder MCP ändern hier etwas → Liste neu laden. */}
      <LiveRefresh types={["diagram.created", "diagram.updated", "diagram.moved", "diagram.deleted"]} projectId={view.project.id} topicId={topicId} />
    </section>
  );
}
