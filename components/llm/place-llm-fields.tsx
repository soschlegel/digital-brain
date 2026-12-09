"use client";

import { useState } from "react";

type Choice = { id: string; name: string; location: "LOCAL" | "EXTERNAL"; model: string; enabled: boolean; supportsTranscription?: boolean; supportsVision?: boolean };

type Mode = "ENDPOINT_THEN_LOCAL" | "ENDPOINT_ONLY" | "LOCAL_ONLY";

export type TranscriptionFieldsInit = {
  /** Transkription auf dem Server ist in der Administration eingeschaltet. */
  localEnabled: boolean;
  transcribe: boolean;
  mode: Mode;
  auto: boolean;
};

const MODE_OPTIONS: Array<{ value: Mode; label: string }> = [
  { value: "ENDPOINT_THEN_LOCAL", label: "KI-Endpunkt, sonst auf diesem Server" },
  { value: "ENDPOINT_ONLY", label: "Nur über den KI-Endpunkt" },
  { value: "LOCAL_ONLY", label: "Nur auf diesem Server" },
];

/**
 * Auswahl „KI-Auswertung“ eines Ortes: erben (nur Topic) / keine / Endpunkt,
 * dazu die Schalter der Funktionen. Ein fremder Dienst wird deutlich
 * gekennzeichnet, mit dem Hinweis, dass Inhalte dorthin gesendet werden.
 * Darunter Weg und Automatik der Transkription — die gelten auch ohne
 * Endpunkt (Transkription auf diesem Server).
 */
export function PlaceLlmFields({
  idPrefix,
  kind,
  choices,
  initialMode,
  initialAnswers,
  initialSummaries,
  initialSuggestions,
  initialReadImages,
  inheritedLabel,
  transcription,
}: {
  idPrefix: string;
  kind: "project" | "topic";
  choices: Choice[];
  initialMode: string;
  initialAnswers: boolean;
  initialSummaries: boolean;
  initialSuggestions: boolean;
  initialReadImages: boolean;
  inheritedLabel: string | null;
  transcription: TranscriptionFieldsInit;
}) {
  const [mode, setMode] = useState(initialMode);
  const chosen = choices.find((c) => c.id === mode) ?? null;
  const canTranscribeEndpoint = Boolean(chosen?.supportsTranscription);
  const canReadImages = Boolean(chosen?.supportsVision);
  // Weg und Automatik: sobald es überhaupt einen Weg gibt (Endpunkt mit der Fähigkeit oder der Server).
  const showTranscription = mode !== "inherit" && (canTranscribeEndpoint || transcription.localEnabled);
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
              passenden Ausschnitte, fürs Zusammenfassen und für Termin- und Aufgabenvorschläge der Text jeder Notiz, Datei und jedes Links
              {chosen.supportsVision ? ", fürs Lesen von Scans und Fotos die Seitenbilder" : ""}
              {chosen.supportsTranscription ? ", fürs Transkribieren die Tonspur von Audio- und Videodateien" : ""}. Dort gelten die Bedingungen des
              Anbieters; jede Anfrage kann dort Kosten verursachen.
            </>
          ) : (
            <>
              <strong>Im eigenen Netz:</strong> Inhalte {placeWord} werden an „{chosen.name}“ (Modell {chosen.model}) gesendet und verlassen das eigene
              Netz nicht. Ist der Rechner aus, warten Zusammenfassungen, Vorschläge{chosen.supportsTranscription ? " und Transkriptionen" : ""}, bis er
              wieder erreichbar ist.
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
          <label className="flex items-center gap-2">
            <input type="checkbox" name="suggestions" defaultChecked={initialSuggestions} data-testid="llm-place-suggestions" /> Termine und Aufgaben
            vorschlagen (im Hintergrund, nur als Vorschlag)
          </label>
          {canReadImages && (
            <label className="flex items-center gap-2">
              <input type="checkbox" name="readImages" defaultChecked={initialReadImages} data-testid="llm-place-read-images" /> Scans und Fotos lesen
              (wenn die Texterkennung nichts findet oder auf Wunsch)
            </label>
          )}
          {canTranscribeEndpoint && (
            <label className="flex items-center gap-2">
              <input type="checkbox" name="transcribe" defaultChecked={transcription.transcribe} data-testid="llm-place-transcribe" /> Audio und Video
              transkribieren (die Tonspur geht an den Endpunkt)
            </label>
          )}
        </fieldset>
      )}
      {!showTranscription && (
        // Nicht sichtbar, aber nicht verloren: gespeicherte Werte gehen unverändert mit.
        <>
          <input type="hidden" name="transcriptionMode" value={transcription.mode} />
          {transcription.auto && <input type="hidden" name="autoTranscribe" value="on" />}
        </>
      )}
      {showTranscription && (
        <fieldset className="flex flex-col gap-2 text-sm" data-testid="llm-place-transcription">
          <legend className="label">Transkription von Audio und Video</legend>
          <div>
            <label className="label" htmlFor={`${idPrefix}-tmode`}>
              Weg
            </label>
            <select id={`${idPrefix}-tmode`} name="transcriptionMode" className="input" defaultValue={transcription.mode} data-testid="llm-place-transcription-mode">
              {MODE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted">
              Der Endpunkt wird nur genutzt, wenn er oben gewählt und „Audio und Video transkribieren“ an ist. Auf diesem Server wird nur
              transkribiert, wenn ein Admin das eingeschaltet hat ({transcription.localEnabled ? "ist an" : "zurzeit aus"}).
            </p>
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="autoTranscribe" defaultChecked={transcription.auto} data-testid="llm-place-auto-transcribe" /> Neue Audio- und
            Videodateien automatisch transkribieren
          </label>
        </fieldset>
      )}
    </>
  );
}
