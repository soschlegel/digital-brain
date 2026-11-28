"use client";

import { ActionForm } from "@/components/action-form";

import { deleteDiagramAction, moveDiagramAction, renameDiagramAction } from "./actions";

export type MoveTarget = { id: string | null; label: string };

/** Umbenennen, Verschieben, Löschen einer Grafik (nur mit Schreibrecht gezeigt). */
export function DiagramCardActions({
  diagramId,
  title,
  currentTopicId,
  moveTargets,
}: {
  diagramId: string;
  title: string;
  currentTopicId: string | null;
  moveTargets: MoveTarget[];
}) {
  const others = moveTargets.filter((t) => t.id !== currentTopicId);
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted hover:text-ink">Bearbeiten</summary>
      <div className="mt-2 flex flex-col gap-3">
        <ActionForm action={renameDiagramAction.bind(null, diagramId)} submitLabel="Umbenennen" submitClassName="btn" resetOnSuccess={false}>
          <label className="sr-only" htmlFor={`rename-${diagramId}`}>
            Neuer Titel
          </label>
          <input id={`rename-${diagramId}`} name="title" defaultValue={title} required maxLength={200} className="input" />
        </ActionForm>
        {others.length > 0 && (
          <ActionForm action={moveDiagramAction.bind(null, diagramId)} submitLabel="Verschieben" submitClassName="btn" resetOnSuccess={false}>
            <label className="sr-only" htmlFor={`move-${diagramId}`}>
              Verschieben nach
            </label>
            <select id={`move-${diagramId}`} name="topicId" className="input">
              {others.map((t) => (
                <option key={t.id ?? "projekt"} value={t.id ?? ""}>
                  {t.label}
                </option>
              ))}
            </select>
          </ActionForm>
        )}
        <ActionForm
          action={deleteDiagramAction.bind(null, diagramId)}
          submitLabel="Löschen"
          submitClassName="btn-danger"
          confirm={`Grafik „${title}“ samt allen Versionen löschen?`}
        >
          {null}
        </ActionForm>
      </div>
    </details>
  );
}
