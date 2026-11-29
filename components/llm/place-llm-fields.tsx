"use client";

import { useState } from "react";

type Choice = { id: string; name: string; location: "LOCAL" | "EXTERNAL"; model: string; enabled: boolean };

/**
 * Auswahl „KI-Auswertung“ eines Ortes: erben (nur Topic) / keine / Endpunkt,
 * dazu die Schalter der Funktionen. Ein fremder Dienst wird deutlich
 * gekennzeichnet, mit dem Hinweis, dass Inhalte dorthin gesendet werden.
 */
export function PlaceLlmFields({
  idPrefix,
  kind,
  choices,
  initialMode,
  initialAnswers,
  initialSummaries,
  inheritedLabel,
}: {
  idPrefix: string;
  kind: "project" | "topic";
  choices: Choice[];
  initialMode: string;
  initialAnswers: boolean;
  initialSummaries: boolean;
  inheritedLabel: string | null;
}) {
  const [mode, setMode] = useState(initialMode);
  const chosen = choices.find((c) => c.id === mode) ?? null;
  const placeWord = kind === "topic" ? "dieses Topics" : "dieses Projekts (und seiner Topics, die nichts anderes festlegen)";
  return (
    <>
      <div>
        <label className="label" htmlFor={`${idPrefix}-mode`}>
          KI-Endpunkt
        </label>
        <select id={`${idPrefix}-mode`} name="mode" className="input" value={mode} onChange={(e) => setMode(e.target.value)} data-testid="llm-place-mode">
          {kind === "topic" && <option value="inherit">Vom Projekt erben{inheritedLabel ? ` (${inheritedLabel})` : ""}</option>}
          <option value="none">Keine KI-Auswertung</option>
          {choices.map((c) => (
            <option key={c.id} value={c.id} disabled={!c.enabled}>
              {c.name} — {c.location === "EXTERNAL" ? "fremder Dienst" : "im eigenen Netz"}
              {c.enabled ? "" : " (ausgeschaltet)"}
            </option>
          ))}
        </select>
      </div>
      {chosen && (
        <div
          className={`rounded-md border p-3 text-sm ${chosen.location === "EXTERNAL" ? "border-danger/40 bg-danger/5" : "border-line bg-bg"}`}
          data-testid="llm-place-notice"
          role="note"
        >
          {chosen.location === "EXTERNAL" ? (
            <>
              <strong>Fremder Dienst:</strong> Inhalte {placeWord} werden an „{chosen.name}“ übertragen (Modell {chosen.model}) — für Antworten die
              passenden Ausschnitte, fürs Zusammenfassen der Text jeder Notiz, Datei und jedes Links. Dort gelten die Bedingungen des Anbieters.
            </>
          ) : (
            <>
              <strong>Im eigenen Netz:</strong> Inhalte {placeWord} werden an „{chosen.name}“ (Modell {chosen.model}) gesendet und verlassen das eigene
              Netz nicht. Ist der Rechner aus, warten Zusammenfassungen, bis er wieder erreichbar ist.
            </>
          )}
        </div>
      )}
      {chosen && (
        <fieldset className="flex flex-col gap-1 text-sm">
          <legend className="label">Funktionen</legend>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="answers" defaultChecked={initialAnswers} data-testid="llm-place-answers" /> Fragen beantworten (Suche)
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="summaries" defaultChecked={initialSummaries} data-testid="llm-place-summaries" /> Zusammenfassen und Verschlagworten
            (im Hintergrund)
          </label>
        </fieldset>
      )}
    </>
  );
}
