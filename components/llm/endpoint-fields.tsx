/**
 * Felder eines KI-Endpunkts (Anlegen und Bearbeiten in der Administration).
 * Der API-Schlüssel wird nie vorausgefüllt — nur „gesetzt“ wird angezeigt.
 */
import type { EndpointView } from "@/lib/llm/endpoints";
import { API_KEY_MAX, MODEL_MAX, NAME_MAX } from "@/lib/llm/endpoints";

export function EndpointFields({ idPrefix, current }: { idPrefix: string; current?: EndpointView }) {
  const id = (n: string) => `${idPrefix}-${n}`;
  return (
    <>
      <div>
        <label className="label" htmlFor={id("name")}>
          Name
        </label>
        <input id={id("name")} name="name" className="input" maxLength={NAME_MAX} required defaultValue={current?.name} placeholder="z. B. Arbeitsrechner (Ollama)" autoComplete="off" />
      </div>
      <div>
        <label className="label" htmlFor={id("provider")}>
          Schnittstelle
        </label>
        <select id={id("provider")} name="provider" className="input" defaultValue={current?.provider ?? "OPENAI_COMPATIBLE"}>
          <option value="OPENAI_COMPATIBLE">OpenAI-kompatibel (Ollama, LM Studio, llama.cpp, vLLM …)</option>
          <option value="ANTHROPIC">Anthropic Messages API (Claude)</option>
        </select>
      </div>
      <div>
        <label className="label" htmlFor={id("baseUrl")}>
          Adresse
        </label>
        <input
          id={id("baseUrl")}
          name="baseUrl"
          className="input"
          inputMode="url"
          required
          maxLength={500}
          defaultValue={current?.baseUrl}
          placeholder="http://rechner.lan:11434/v1 oder https://api.anthropic.com"
          autoComplete="off"
        />
        <p className="mt-1 text-xs text-muted">Nur http:// oder https://, ohne Zugangsdaten. Adressen im eigenen Netz sind erlaubt. „/v1“ am Ende ist optional.</p>
      </div>
      <div>
        <label className="label" htmlFor={id("model")}>
          Modell
        </label>
        <input id={id("model")} name="model" className="input" required maxLength={MODEL_MAX} defaultValue={current?.model} placeholder="z. B. llama3.2 oder claude-haiku-5-5" autoComplete="off" />
      </div>
      <div>
        <label className="label" htmlFor={id("apiKey")}>
          API-Schlüssel <span className="font-normal text-muted">(optional{current?.hasApiKey ? " — gesetzt; leer lassen = unverändert" : ""})</span>
        </label>
        <input id={id("apiKey")} name="apiKey" type="password" className="input" maxLength={API_KEY_MAX} autoComplete="new-password" data-testid="llm-api-key" />
        {current?.hasApiKey && (
          <label className="mt-1 flex items-center gap-2 text-sm">
            <input type="checkbox" name="clearApiKey" /> Schlüssel entfernen
          </label>
        )}
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className="label">Wo läuft der Endpunkt?</legend>
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="location" value="LOCAL" defaultChecked={(current?.location ?? "LOCAL") === "LOCAL"} className="mt-1" />
          <span>
            <strong>Im eigenen Netz</strong> — z. B. ein Rechner mit Ollama oder LM Studio. Inhalte verlassen das Netz nicht.
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="location" value="EXTERNAL" defaultChecked={current?.location === "EXTERNAL"} className="mt-1" />
          <span>
            <strong>Fremder Dienst</strong> — z. B. Claude über die Anthropic-API. Inhalte der zugewiesenen Orte werden dorthin übertragen.
          </span>
        </label>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor={id("contextChars")}>
            Kontext (Zeichen)
          </label>
          <input id={id("contextChars")} name="contextChars" type="number" min={2000} max={2000000} className="input" defaultValue={current?.contextChars ?? 24000} />
        </div>
        <div>
          <label className="label" htmlFor={id("maxOutputTokens")}>
            Antwort (Token)
          </label>
          <input id={id("maxOutputTokens")} name="maxOutputTokens" type="number" min={64} max={128000} className="input" defaultValue={current?.maxOutputTokens ?? 2048} />
        </div>
        <div>
          <label className="label" htmlFor={id("timeoutSeconds")}>
            Zeitlimit (s)
          </label>
          <input id={id("timeoutSeconds")} name="timeoutSeconds" type="number" min={5} max={900} className="input" defaultValue={current?.timeoutSeconds ?? 120} />
        </div>
        <div>
          <label className="label" htmlFor={id("maxConcurrent")}>
            Gleichzeitig
          </label>
          <input id={id("maxConcurrent")} name="maxConcurrent" type="number" min={1} max={16} className="input" defaultValue={current?.maxConcurrent ?? 1} />
        </div>
      </div>
      <div className="flex flex-col gap-1 text-sm">
        {/* Beim Bearbeiten steht dafür der Schalter an der Karte (speichert sofort). */}
        {!current && (
          <label className="flex items-center gap-2">
            <input type="checkbox" name="enabled" defaultChecked /> Eingeschaltet
          </label>
        )}
        <label className="flex items-center gap-2">
          <input type="checkbox" name="selectable" defaultChecked={current?.selectable ?? true} /> Allgemein wählbar (Verwalter von Projekten und Topics dürfen ihn zuweisen)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="supportsVision" defaultChecked={current?.supportsVision ?? false} /> Versteht Bilder (Scans und Fotos lesen)
        </label>
      </div>
      <fieldset className="flex flex-col gap-2 rounded-md border border-line p-3 text-sm">
        <legend className="px-1 font-medium">Transkription (Audio und Video)</legend>
        <label className="flex items-start gap-2">
          <input type="checkbox" name="supportsTranscription" defaultChecked={current?.supportsTranscription ?? false} className="mt-1" data-testid="llm-supports-transcription" />
          <span>
            Kann transkribieren — OpenAI-kompatibel über <code>…/v1/audio/transcriptions</code> (z. B. speaches, LocalAI, whisper.cpp-Server, OpenAI).
          </span>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor={id("transcriptionModel")}>
              Modell für Transkription
            </label>
            <input
              id={id("transcriptionModel")}
              name="transcriptionModel"
              className="input"
              maxLength={MODEL_MAX}
              defaultValue={current?.transcriptionModel ?? ""}
              placeholder="leer = Modell oben, z. B. whisper-1"
              autoComplete="off"
            />
          </div>
          <div>
            <label className="label" htmlFor={id("transcriptionMaxMb")}>
              Größte Datei (MB)
            </label>
            <input id={id("transcriptionMaxMb")} name="transcriptionMaxMb" type="number" min={1} max={2000} className="input" defaultValue={current?.transcriptionMaxMb ?? 24} />
          </div>
        </div>
        <p className="text-xs text-muted">Längere Aufnahmen werden in Abschnitte geteilt (höchstens 10 Minuten bzw. passend zur Größe) und nacheinander gesendet.</p>
      </fieldset>
    </>
  );
}
