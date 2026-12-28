"use client";

import type { ReactNode } from "react";

import { ActionForm } from "@/components/action-form";
import { PublicTopicNotice } from "@/components/shares/public-topic-notice";
import { MoveForm } from "@/components/content/move-form";
import type { MoveChoiceProject } from "@/lib/content/move-text";

import { deleteDiagramAction, moveDiagramAction, renameDiagramAction } from "./actions";

/** Umbenennen, Verschieben, Löschen einer Grafik (nur mit Schreibrecht gezeigt). */
export function DiagramCardActions({
  diagramId,
  title,
  current,
  moveChoices,
  publicShares,
  publicTopic = false,
  children,
}: {
  diagramId: string;
  title: string;
  /** Ort der Grafik samt Projektname (für die Rückfrage beim Projektwechsel). */
  current: { projectId: string; projectName: string; topicId: string | null };
  /** Alle Orte mit Schreibrecht (auch andere Projekte). */
  moveChoices: MoveChoiceProject[];
  /** Offene öffentliche Links der Grafik (erlöschen beim Verschieben). */
  publicShares?: number;
  /** Topic öffentlich geteilt: Der Titel ist für Besucher sichtbar. */
  publicTopic?: boolean;
  /** Weitere Abschnitte vor „Löschen“ (Eingang). */
  children?: ReactNode;
}) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted hover:text-ink">Bearbeiten</summary>
      <div className="mt-2 flex flex-col gap-3">
        {publicTopic && <PublicTopicNotice edit />}
        <ActionForm action={renameDiagramAction.bind(null, diagramId)} submitLabel="Umbenennen" submitClassName="btn" resetOnSuccess={false}>
          <label className="sr-only" htmlFor={`rename-${diagramId}`}>
            Neuer Titel
          </label>
          <input id={`rename-${diagramId}`} name="title" defaultValue={title} required maxLength={200} className="input" />
        </ActionForm>
        <MoveForm
          action={moveDiagramAction.bind(null, diagramId)}
          kind="diagram"
          title={title}
          current={current}
          projects={moveChoices}
          publicShares={publicShares}
          selectId={`move-${diagramId}`}
          label="Verschieben nach"
          labelHidden
          className="flex flex-col gap-3"
        />
        {children}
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
