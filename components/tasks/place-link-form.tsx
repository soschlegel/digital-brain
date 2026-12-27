"use client";

import { useActionState, useEffect, useState } from "react";

import { linkTaskPlaceAction, unlinkTaskPlaceAction } from "@/app/(app)/projekte/task-actions";
import { PlacePicker, type PickerProject } from "@/components/places/place-picker";
import { ownFormAction } from "@/components/realtime/own-form-action";
import { allPlaces, placeLabel } from "@/lib/places/picker";

const HEADING_ID = "verknuepfte-projekte";

/** Ziel wählen und mit der Aufgabe verknüpfen. Vorbelegt ist nichts, damit kein Klick aus Versehen das erste Projekt trifft. */
export function PlaceLinkForm({ taskId, projects }: { taskId: string; projects: PickerProject[] }) {
  const [state, action, pending] = useActionState(ownFormAction(linkTaskPlaceAction.bind(null, taskId)), { ok: false });
  const [value, setValue] = useState("");
  const [lastSeq, setLastSeq] = useState(state.seq);
  if (state.seq !== lastSeq) {
    setLastSeq(state.seq);
    if (state.ok) setValue("");
  }
  return (
    <form action={action} className="flex flex-col gap-2" data-testid="place-link-form">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 max-w-lg flex-1 basis-60">
          <PlacePicker
            id="task-place-link"
            name="place"
            label="Projekt oder Topic"
            projects={projects}
            value={value}
            onChange={setValue}
            directLabel="Ganzes Projekt"
            testId="place-link-target"
            fallback={
              <div>
                <label htmlFor="task-place-link" className="label">
                  Projekt oder Topic
                </label>
                <select id="task-place-link" name="place" className="input" required value={value} onChange={(e) => setValue(e.target.value)}>
                  <option value="" disabled>
                    Ort wählen …
                  </option>
                  {allPlaces(projects).map((p) => (
                    <option key={p.key} value={p.value}>
                      {placeLabel(p)}
                    </option>
                  ))}
                </select>
              </div>
            }
          />
        </div>
        <button type="submit" className="btn min-h-11 sm:min-h-10" disabled={pending || !value} data-testid="place-link-add">
          {pending ? "…" : "Verknüpfen"}
        </button>
      </div>
      {state.error && !pending && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      {/* Immer vorhanden, damit Bildschirmleser die Bestätigung ansagen. */}
      <p role="status" className="sr-only">
        {state.ok && !pending ? state.message : ""}
      </p>
    </form>
  );
}

/** „Entfernen“ an einer Verknüpfung. Mit ihr verschwindet der Knopf; der Fokus geht dann auf die Überschrift des Abschnitts. */
export function PlaceUnlinkButton({ taskId, target, label }: { taskId: string; target: { projectId: string; topicId: string | null }; label: string }) {
  const [state, action, pending] = useActionState(ownFormAction(unlinkTaskPlaceAction.bind(null, taskId, target)), { ok: false });
  useEffect(
    () => () => {
      // Nur wenn der Fokus mit der Zeile verloren ging, nicht wenn jemand schon woanders ist.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) document.getElementById(HEADING_ID)?.focus();
      });
    },
    [],
  );
  return (
    <form action={action} className="flex flex-wrap items-center justify-end gap-2">
      {state.error && !pending && (
        <span role="alert" className="text-sm text-danger">
          {state.error}
        </span>
      )}
      <button type="submit" className="btn max-sm:min-h-11" disabled={pending} aria-label={`Verknüpfung mit ${label} entfernen`} data-testid="place-unlink">
        {pending ? "…" : "Entfernen"}
      </button>
    </form>
  );
}
