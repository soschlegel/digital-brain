import Link from "next/link";

import { CreateDisclosure } from "@/components/create-disclosure";
import { HelpLink } from "@/components/HelpLink";
import { LiveRefresh } from "@/components/realtime/live-refresh";

import { listWritablePlaces, type Actor, type ProjectView } from "@/lib/access";
import type { MoveChoiceProject } from "@/lib/content/move-text";
import { listDiagrams } from "@/lib/diagrams/service";

import { createDiagramAction } from "./actions";
import { CreateDiagramForm } from "./create-diagram-form";
import { DiagramCardActions } from "./diagram-card-actions";
import { ExcalidrawThumb } from "./excalidraw-thumb";
import { MermaidThumb } from "./mermaid-thumb";

const KIND_LABEL = { MERMAID: "Mermaid", EXCALIDRAW: "Excalidraw" } as const;

/** Orte, an die der Akteur Grafiken verschieben darf (mind. EDITOR, auch andere Projekte). */
async function moveChoices(actor: Actor): Promise<MoveChoiceProject[]> {
  return (await listWritablePlaces(actor)).map((p) => ({ id: p.id, name: p.name, slug: p.slug, places: p.places.map((pl) => ({ topicId: pl.topicId, topicName: pl.topicName })) }));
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
}: {
  actor: Actor;
  view: ProjectView;
  topicId: string | null;
  /** Adresse dieser Übersicht, z. B. /projekte/x/grafiken. */
  basePath: string;
  canEdit: boolean;
}) {
  const diagrams = await listDiagrams(actor, { projectId: view.project.id, topicId }, { withMermaidSource: true });
  const targets = canEdit ? await moveChoices(actor) : [];
  const dateFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <HelpLink to="grafiken" />
      </div>
      {canEdit && (
        <CreateDisclosure label="+ Grafik" defaultOpen={diagrams.length === 0} testId="new-diagram">
          <h2 className="mb-3 text-lg font-semibold">Neue Grafik</h2>
          <CreateDiagramForm action={createDiagramAction.bind(null, { projectId: view.project.id, topicId })} />
        </CreateDisclosure>
      )}
      {diagrams.length === 0 ? (
        <p className="muted" data-testid="diagram-empty">
          Noch keine Grafiken.
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="diagram-list">
          {diagrams.map((d) => (
            <li key={d.id} className="card flex flex-col gap-2" data-testid="diagram-card">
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
            </li>
          ))}
        </ul>
      )}
      {/* Andere Tabs, Nutzer oder MCP ändern hier etwas → Liste neu laden. */}
      <LiveRefresh types={["diagram.created", "diagram.updated", "diagram.moved", "diagram.deleted"]} projectId={view.project.id} topicId={topicId} />
    </div>
  );
}
