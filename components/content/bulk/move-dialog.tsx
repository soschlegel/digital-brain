"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { moveManyAction, moveManyChoicesAction, previewMoveManyAction } from "@/app/(app)/projekte/move-many-actions";
import { HelpLink } from "@/components/HelpLink";
import { PlacePicker, type PickerProject } from "@/components/places/place-picker";
import { CheckIcon, CloseIcon } from "@/components/shell/icons";
import type { MoveManyReport } from "@/lib/content/move-many";
import { movePickerProjects } from "@/lib/content/move-text";

import { entryStatusText, moveButtonLabel, previewSummary, splitCommonEffects, type SelectItem } from "./selection-text";

const KIND_WORD = { note: "Notiz", file: "Datei", link: "Link", diagram: "Grafik" } as const;

/**
 * „Verschieben …“ für die Auswahl: Ortswahl (öffnet sich gleich; mit dem
 * Finger ohne Tastatur), danach die Vorschau als kurze Liste — was geht, was
 * nicht und warum, besondere Folgen — und „n Einträge verschieben“. Am Handy
 * ein Blatt über die ganze Höhe, sonst ein Dialog in der Mitte.
 */
export function MoveManyDialog({
  items,
  current,
  onClose,
  onDone,
}: {
  items: SelectItem[];
  current: { projectId: string; topicId: string | null };
  onClose: () => void;
  onDone: (report: MoveManyReport) => void;
}) {
  const [projects, setProjects] = useState<PickerProject[] | null>(null);
  const [target, setTarget] = useState("");
  const [take, setTake] = useState(true);
  const [preview, setPreview] = useState<MoveManyReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const panel = useRef<HTMLDivElement>(null);
  const requestSeq = useRef(0);

  const { projectId, topicId } = current;
  useEffect(() => {
    let alive = true;
    moveManyChoicesAction().then(
      (choices) => alive && setProjects(movePickerProjects(choices, { projectId, topicId })),
      () => alive && setError("Die Orte ließen sich nicht laden. Bitte erneut versuchen."),
    );
    // Fokus in den Dialog, ohne ein Eingabefeld (keine Bildschirmtastatur).
    panel.current?.focus();
    return () => {
      alive = false;
    };
  }, [projectId, topicId]);

  function loadPreview(value: string, takeAttachments: boolean) {
    const seq = ++requestSeq.current;
    setError(null);
    startTransition(async () => {
      const res = await previewMoveManyAction({ items: items.map(({ type, id }) => ({ type, id })), target: value, takeAttachments });
      if (seq !== requestSeq.current) return;
      if (res.ok) setPreview(res.report);
      else {
        setPreview(null);
        setError(res.error);
      }
    });
  }

  function run() {
    if (!preview) return;
    setError(null);
    startTransition(async () => {
      const res = await moveManyAction({ items: items.map(({ type, id }) => ({ type, id })), target, takeAttachments: take });
      if (res.ok) onDone(res.report);
      else setError(res.error);
    });
  }

  const hasAttachments = preview?.entries.some((e) => e.attachments && (e.attachments.moving.length > 0 || e.attachments.staying.some((s) => s.why === "off"))) ?? false;
  const count = items.length;
  const split = preview ? splitCommonEffects(preview.entries) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" data-testid="move-many-dialog">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="move-many-title"
        tabIndex={-1}
        className="flex max-h-[100dvh] w-full flex-col gap-3 bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] shadow-2xl outline-none max-sm:h-[100dvh] sm:max-h-[85vh] sm:max-w-lg sm:rounded-2xl sm:pt-4"
        onKeyDown={(e) => {
          if (e.key === "Escape" && !pending) {
            e.preventDefault();
            onClose();
          }
        }}
      >
        <div className="flex items-center gap-2">
          <h2 id="move-many-title" className="min-w-0 flex-1 text-lg font-semibold">
            {count === 1 ? "1 Eintrag verschieben" : `${count} Einträge verschieben`}
          </h2>
          <HelpLink to="mehrereVerschieben" compact label="Wie funktioniert das Verschieben mehrerer Einträge?" />
          <button type="button" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted hover:text-ink" aria-label="Schließen" onClick={onClose} disabled={pending}>
            <CloseIcon size={18} />
          </button>
        </div>

        {projects === null && !error && <p className="muted text-sm">Orte werden geladen …</p>}
        {projects !== null && projects.length === 0 && <p className="muted text-sm">Es gibt keinen anderen Ort, an dem du anlegen darfst.</p>}
        {projects !== null && projects.length > 0 && (
          <PlacePicker
            id="move-many-target"
            name="target"
            label="Wohin?"
            projects={projects}
            value={target}
            onChange={(v) => {
              setTarget(v);
              loadPreview(v, take);
            }}
            testId="move-many-target"
            autoOpen
          />
        )}

        {error && (
          <p className="rounded-md border border-red-300 bg-red-50 p-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200" role="alert" data-testid="move-many-error">
            {error}
          </p>
        )}

        {target && pending && !preview && <p className="muted text-sm">Prüfe …</p>}

        {preview && (
          <>
            <div className="flex flex-col gap-1 text-sm">
              <p className="[overflow-wrap:anywhere]" data-testid="move-many-target-label">
                Nach <span className="font-medium">„{preview.target.label}“</span>
              </p>
              <p data-testid="move-many-summary">{previewSummary(preview.counts)}</p>
              {split && split.common.length > 0 && (
                <ul className="flex list-disc flex-col gap-0.5 pl-5 text-xs text-amber-900 dark:text-amber-200" data-testid="move-many-common">
                  {split.common.map((f, i) => (
                    <li key={i} className="[overflow-wrap:anywhere]">
                      {f.text}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {hasAttachments && (
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={take}
                  onChange={(e) => {
                    setTake(e.target.checked);
                    loadPreview(target, e.target.checked);
                  }}
                  data-testid="move-many-attachments"
                />
                <span>Eingebettete Bilder und Anhänge mitnehmen</span>
              </label>
            )}
            <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto rounded-lg border border-line text-sm" data-testid="move-many-preview">
              {preview.entries.map((e) => (
                <li key={`${e.type}:${e.id}`} className="flex flex-col gap-1 px-3 py-2" data-status={e.status} data-testid="move-many-entry">
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span aria-hidden="true" className={`flex w-3.5 shrink-0 justify-center self-center ${e.status === "rejected" ? "text-red-700 dark:text-red-300" : e.status === "here" ? "text-muted" : "text-accent-700"}`}>
                      {e.status === "rejected" ? <CloseIcon size={14} /> : e.status === "here" ? "–" : <CheckIcon size={14} />}
                    </span>
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <span className="font-medium">{e.title ?? "Unbekannter Eintrag"}</span> <span className="text-xs text-muted">({KIND_WORD[e.type]})</span>
                    </span>
                  </div>
                  <p className={`pl-5 text-xs ${e.status === "rejected" ? "text-red-800 dark:text-red-200" : "text-muted"}`}>{entryStatusText(e)}</p>
                  {split && split.effectsOf(e).length > 0 && (
                    <ul className="flex list-disc flex-col gap-0.5 pl-9 text-xs text-amber-900 dark:text-amber-200" data-testid="move-many-effects">
                      {split.effectsOf(e).map((f, i) => (
                        <li key={i} className="[overflow-wrap:anywhere]">
                          {f.text}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="mt-auto flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" className="btn" onClick={onClose} disabled={pending}>
            Abbrechen
          </button>
          <button type="button" className="btn-primary" onClick={run} disabled={!preview || preview.counts.move === 0 || pending} data-testid="move-many-run">
            {pending && preview ? "Bitte warten …" : preview ? moveButtonLabel(preview.counts.move) : "Verschieben"}
          </button>
        </div>
      </div>
    </div>
  );
}
