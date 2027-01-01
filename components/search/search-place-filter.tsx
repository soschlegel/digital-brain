"use client";

import type { ReactNode } from "react";

import { PlacePicker, type PickerProject } from "@/components/places/place-picker";

/**
 * Filter „Ort“ der Suche: EINE Ortswahl statt der Auswahlen „Projekt“ und
 * „Topic“. Schreibt dieselben Felder wie bisher (`projekt` = Projekt-Id,
 * `topic` = `projektId:topicId`), damit Adressen und Links gleich bleiben.
 * Ohne JavaScript bleiben die beiden bisherigen `<select>` (fallback). Sie
 * müssen so hoch sein wie die Ortswahl: Darunter stehen schon die Treffer.
 */
export function SearchPlaceFilter({ projects, value, fallback }: { projects: PickerProject[]; value: string; fallback: ReactNode }) {
  return (
    <div className="min-w-[14rem] max-w-full flex-1 sm:max-w-sm">
      <PlacePicker
        id="search-place"
        name="ort"
        label="Ort"
        projects={projects}
        defaultValue={value}
        empty={{ label: "Alle Orte", value: "" }}
        directLabel="Ganzes Projekt"
        fallback={fallback}
        testId="search-place"
        renderFields={(v) => (
          <>
            <input type="hidden" name="projekt" value={v.startsWith("p:") ? v.slice(2) : ""} />
            <input type="hidden" name="topic" value={v && !v.startsWith("p:") ? v : ""} />
          </>
        )}
      />
    </div>
  );
}
