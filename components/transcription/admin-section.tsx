/**
 * Abschnitt der Administration: „Transkription auf diesem Server“ (Standard
 * aus) mit Modellwahl, Sprache, Zustand der Programme und Modellen. Die
 * Aktionen prüfen selbst auf Admin (lib/transcription/settings.ts).
 */
import { deleteModelAction, downloadModelAction, setLocalTranscriptionAction, setLocalTranscriptionEnabledAction } from "@/app/(app)/verwaltung/transcription-actions";
import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { AutoRefresh } from "@/components/content/auto-refresh";
import { formatBytes } from "@/lib/content/storage";
import { transcriptionThreads } from "@/lib/transcription/config";
import { WHISPER_MODEL_NAMES, WHISPER_MODELS } from "@/lib/transcription/models";
import { LANGUAGE_LABEL, localStatus, modelOverview } from "@/lib/transcription/settings";
import { LANGUAGES } from "@/lib/transcription/tools";
import { Guide } from "@/components/ui/guide";
import { SettingSwitch } from "@/components/ui/switch";

export async function LocalTranscriptionSettings() {
  const [s, models] = await Promise.all([localStatus(), modelOverview()]);
  const downloading = models.some((m) => m.state?.state === "downloading");
  return (
    <section id="transkription" className="card flex max-w-xl scroll-mt-20 flex-col gap-3 sm:scroll-mt-6" data-testid="transcription-settings">
      <SettingSwitch
        heading
        id="schalter-transkription"
        label="Transkription auf diesem Server"
        hintTestId="transcription-status"
        hint={
          s.ready
            ? `Bereit (Modell ${s.model}, ${transcriptionThreads()} Threads).`
            : s.enabled
              ? `Eingeschaltet, aber noch nicht bereit: ${s.reason}`
              : "Ausgeschaltet (Standard) — Audio und Video werden nur über einen KI-Endpunkt transkribiert, falls einem Ort einer zugewiesen ist."
        }
        help={<HelpLink to="transkriptAdmin" compact />}
        on={s.enabled}
        action={setLocalTranscriptionEnabledAction.bind(null, !s.enabled)}
        testId="transcription-enabled"
      />
      <Guide title="Erläuterung: Was passiert auf dem Server?">
        <p className="muted">
          Eingeschaltet wandelt der Server Audio- und Videodateien mit ffmpeg in reinen Ton um und schreibt sie mit whisper.cpp auf (Modell
          „Whisper“ in der gewählten Größe). Die Aufnahme verlässt den Server dabei nicht. Es läuft immer höchstens eine Transkription zugleich, mit
          niedriger Priorität und begrenzter Thread-Zahl — andere Hintergrundarbeit läuft weiter, wird aber spürbar langsamer, solange transkribiert
          wird. Auf einer NAS-CPU kann eine Stunde Aufnahme mehrere Stunden dauern (Richtwert, abhängig von Modell und CPU).
        </p>
        <p className="muted">
          Das Modell ist nicht im Image: Erst „Modell laden“ holt die Datei einmalig von Hugging Face (offizieller Speicher des whisper.cpp-Projekts)
          nach <code>DATA_DIR/models/</code>; Größe und Prüfsumme werden geprüft. Modelle müssen nicht gesichert werden — sie lassen sich jederzeit neu
          laden. Programme: <code>{s.ffmpeg ? "ffmpeg vorhanden" : "ffmpeg fehlt"}</code>, <code>{s.whisper ? "whisper.cpp vorhanden" : "whisper.cpp fehlt"}</code>.
        </p>
        <p className="muted">
          Welche Orte transkribieren und ob automatisch, legen die Verwalter je Projekt bzw. Topic unter „KI-Auswertung“ fest.
        </p>
      </Guide>
      {/* Ausgeschaltet eingeklappt: Größe, Sprache und Modelle braucht erst, wer einschaltet. */}
      <Guide title="Modell und Sprache" open={s.enabled} testId="transcription-setup">
        <ActionForm action={setLocalTranscriptionAction} submitLabel="Speichern" submitClassName="btn" resetOnSuccess={false}>
          <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="transcription-model">
              Modellgröße
            </label>
            <select id="transcription-model" name="model" className="input" defaultValue={s.model} data-testid="transcription-model">
              {WHISPER_MODEL_NAMES.map((n) => (
                <option key={n} value={n}>
                  {WHISPER_MODELS[n].label} — {WHISPER_MODELS[n].hint}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="transcription-language">
              Sprache der Aufnahmen
            </label>
            <select id="transcription-language" name="language" className="input" defaultValue={s.language}>
              {LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {LANGUAGE_LABEL[l]}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted">Gilt auch für Anfragen an KI-Endpunkte. „Automatisch erkennen“ irrt bei kurzen Aufnahmen öfter.</p>
          </div>
          </div>
        </ActionForm>
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line text-sm" data-testid="transcription-models">
          {models.map((m) => {
            const st = m.state;
            return (
              <li key={m.name} className="flex flex-wrap items-center gap-2 px-3 py-2" data-testid={`transcription-model-${m.name}`}>
                <span className="font-medium">{WHISPER_MODELS[m.name].label}</span>
                <span className="text-muted" data-testid="transcription-model-state">
                  {m.present
                    ? "geladen"
                    : st?.state === "downloading"
                      ? `wird geladen … ${st.total ? Math.floor((st.bytes / st.total) * 100) : 0} % (${formatBytes(st.bytes)})`
                      : st?.state === "failed"
                        ? `Fehler: ${st.error ?? "unbekannt"}`
                        : "nicht geladen"}
                </span>
                <span className="ml-auto flex gap-2">
                  {!m.present && st?.state !== "downloading" && (
                    <ActionForm action={downloadModelAction.bind(null, m.name)} submitLabel="Modell laden" submitClassName="btn" className="inline-flex" confirm={`Modell „${m.name}“ (${WHISPER_MODELS[m.name].label}) jetzt von Hugging Face laden?`}>
                      {null}
                    </ActionForm>
                  )}
                  {m.present && (
                    <ActionForm action={deleteModelAction.bind(null, m.name)} submitLabel="Löschen" submitClassName="btn" className="inline-flex" confirm={`Modell „${m.name}“ löschen?`}>
                      {null}
                    </ActionForm>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </Guide>
      <AutoRefresh active={downloading} intervalMs={3000} />
    </section>
  );
}
