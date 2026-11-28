import Link from "next/link";

import { LiveRefresh } from "@/components/realtime/live-refresh";

import { atLeast, type Actor, type ProjectView } from "@/lib/access";
import { listDiagrams } from "@/lib/diagrams/service";

import { createDiagramAction } from "./actions";
import { CreateDiagramForm } from "./create-diagram-form";
import { DiagramCardActions, type MoveTarget } from "./diagram-card-actions";
import { MermaidThumb } from "./mermaid-thumb";

const KIND_LABEL = { MERMAID: "Mermaid", EXCALIDRAW: "Excalidraw" } as const;

/** Orte im Projekt, an die der Akteur Grafiken verschieben darf (mind. EDITOR). */
function moveTargets(view: ProjectView): MoveTarget[] {
  const out: MoveTarget[] = [];
  if (atLeast(view.role, "EDITOR")) out.push({ id: null, label: "Projekt (ohne Topic)" });
  for (const t of view.topics) {
    if (atLeast(view.topicRoles.get(t.id) ?? "NONE", "EDITOR")) out.push({ id: t.id, label: `Topic: ${t.name}` });
  }
  return out;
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
  const targets = canEdit ? moveTargets(view) : [];
  const dateFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });

  return (
    <div className="flex flex-col gap-4">
      {canEdit && (
        <section className="card">
          <h2 className="mb-3 text-lg font-semibold">Neue Grafik</h2>
          <CreateDiagramForm action={createDiagramAction.bind(null, { projectId: view.project.id, topicId })} />
        </section>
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
                ) : d.hasPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element -- geprüftes PNG über eigene Route
                  <img
                    src={`/api/grafiken/${d.id}/vorschau?v=${d.version}`}
                    alt={`Vorschau: ${d.title}`}
                    className="h-full w-full object-contain"
                    loading="lazy"
                    data-testid="diagram-thumb"
                  />
                ) : (
                  <span className="flex h-full items-center justify-center text-xs text-muted">Keine Vorschau</span>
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
              {canEdit && <DiagramCardActions diagramId={d.id} title={d.title} currentTopicId={d.topicId} moveTargets={targets} />}
            </li>
          ))}
        </ul>
      )}
      {/* Andere Tabs, Nutzer oder MCP ändern hier etwas → Liste neu laden. */}
      <LiveRefresh types={["diagram.created", "diagram.updated", "diagram.moved", "diagram.deleted"]} projectId={view.project.id} topicId={topicId} />
    </div>
  );
}
