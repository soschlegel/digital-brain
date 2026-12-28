"use client";

import { ActionForm } from "@/components/action-form";
import { markPublic } from "@/lib/places/picker";
import { PlacePicker } from "@/components/places/place-picker";
import type { ActionState } from "@/lib/action";
import { moveAttachmentsText, moveConfirmText, moveGroups, moveOptionValue, movePickerProjects, type MoveChoiceProject, type MoveKind } from "@/lib/content/move-text";

type Props = {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  kind: MoveKind;
  title: string;
  current: { projectId: string; projectName: string; topicId: string | null };
  /** Alle Orte mit Schreibrecht (lib/access listWritablePlaces). */
  projects: MoveChoiceProject[];
  selectId: string;
  /** Beschriftung der Auswahl (Standard „Ziel“). */
  label?: string;
  /** Beschriftung nur für Screenreader. */
  labelHidden?: boolean;
  /** Aktuellen Ort wählbar lassen (Dateien: nur den Ordner ändern). */
  includeCurrent?: boolean;
  /** Nur Notizen: Zahl der Verweise auf Inhalte des aktuellen Projekts. */
  referencesIntoCurrent?: number;
  /** Nur Notizen: Zahl der eigenen Anhänge, die mitwandern. */
  attachments?: number;
  /** Offene öffentliche Links (erlöschen beim Verschieben, Rückfrage nennt das); nicht bei Repos. */
  publicShares?: number;
  /** Nur Repos: Kurzname und Anfang der Clone-Adresse (ohne `/git/…`). */
  repo?: { slug: string; base: string };
  className?: string;
  /** Weitere Felder vor der Auswahl (z. B. Ordner). */
  children?: React.ReactNode;
};

/**
 * Verschieben an jeden Ort mit Schreibrecht. Auswahl über die Ortswahl
 * (`PlacePicker`: Suche, Baum, „Zuletzt benutzt“); ohne JavaScript das
 * bisherige native `<select>` mit einer Gruppe je Projekt — gleicher
 * Feldname `target`, gleiche Werte. Wechselt das Projekt, fragt das
 * Formular vorher nach, wer den Inhalt danach sieht
 * (lib/content/move-text.ts). Ohne JavaScript wird ohne Rückfrage gesendet —
 * die Rechte prüft ohnehin der Dienst.
 */
export function MoveForm(props: Props) {
  const groups = moveGroups(props.projects, props.current, { includeCurrent: props.includeCurrent });
  if (groups.length === 0) return null;
  const byValue = new Map(groups.flatMap((g) => g.options.map((o) => [o.value, o] as const)));
  const names = new Map(props.projects.map((p) => [p.id, p] as const));
  const currentValue = moveOptionValue(props.current.projectId, props.current.topicId);
  const pickerProjects = movePickerProjects(props.projects, props.current, { includeCurrent: props.includeCurrent });

  const fallback = (
    <div>
      <label htmlFor={props.selectId} className={props.labelHidden ? "sr-only" : "label"}>
        {props.label ?? "Ziel"}
      </label>
      <select id={props.selectId} name="target" className="input" defaultValue={props.includeCurrent ? currentValue : undefined} data-testid={`${props.selectId}-select`}>
        {groups.map((g) => (
          <optgroup key={g.projectId} label={g.label}>
            {g.options.map((o) => (
              <option key={o.value} value={o.value}>
                {/* Ohne JavaScript entfällt die Rückfrage; Repos zeigt der Link nie. */}
                {markPublic(o.label, props.kind !== "repo" && !o.current && o.shared)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );

  return (
    <ActionForm
      action={props.action}
      submitLabel="Verschieben"
      submitClassName="btn"
      resetOnSuccess={false}
      className={props.className ?? "flex flex-col gap-2"}
      confirm={(form) => {
        const option = byValue.get(String(new FormData(form).get("target") ?? ""));
        if (!option) return null;
        const project = names.get(option.projectId);
        // Derselbe Ort (bei Dateien nur ein anderer Ordner): Die Leserschaft bleibt.
        if (!project || option.current) return null;
        const place = option.topicId ? project.places.find((p) => p.topicId === option.topicId) : null;
        const topicName = place?.topicName;
        return moveConfirmText({
          kind: props.kind,
          title: props.title,
          from: { projectId: props.current.projectId, projectName: props.current.projectName },
          to: { projectId: project.id, projectName: project.name, placeLabel: topicName ? `${project.name} › ${topicName}` : project.name },
          referencesIntoOld: props.referencesIntoCurrent,
          attachments: props.attachments,
          publicShares: props.publicShares,
          intoPublicTopic: place?.shared,
          newCloneUrl: props.repo ? `${props.repo.base}/git/${project.slug}/${props.repo.slug}.git` : undefined,
        });
      }}
    >
      {props.children}
      <PlacePicker
        id={props.selectId}
        name="target"
        label={props.label ?? "Ziel"}
        labelClassName={props.labelHidden ? "sr-only" : "label"}
        projects={pickerProjects}
        defaultValue={props.includeCurrent ? currentValue : undefined}
        fallback={fallback}
        testId={props.selectId}
      />
      {props.attachments ? (
        <p className="text-xs text-muted" data-testid="move-attachments-hint">
          {moveAttachmentsText(props.attachments)}
        </p>
      ) : null}
    </ActionForm>
  );
}
