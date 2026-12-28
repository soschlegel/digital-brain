/**
 * Abschnitt „Transkript“ auf der Detailseite einer Audio-/Videodatei:
 * Zustand, „Transkribieren“/„Neu transkribieren“/„Abbrechen“ (ab
 * Bearbeitungsrecht), fertiger Text mit Zeitmarken, „Kopieren“, „Als Notiz
 * übernehmen“, Herkunft klein dabei. Rechte prüft der Dienst.
 */
import { cancelTranscriptionAction, requestTranscriptionAction, transcriptToNoteAction } from "@/app/(app)/projekte/transcription-actions";
import { PublicTopicNoticeAt } from "@/components/shares/public-topic-notice-at";
import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { AutoRefresh } from "@/components/content/auto-refresh";
import { formatDateTime } from "@/components/labels";
import { Badge } from "@/components/ui/badge";
import type { Actor } from "@/lib/access";
import { formatClock } from "@/lib/transcription/format";
import { getTranscriptView, originLine, type TranscriptInfo } from "@/lib/transcription/service";

import { TranscriptText } from "./transcript-text";

const STATE_LABEL: Record<TranscriptInfo["state"], string> = {
  QUEUED: "eingereiht",
  RUNNING: "läuft",
  WAITING: "wartet auf den KI-Endpunkt",
  DONE: "fertig",
  FAILED: "Fehler",
  CANCELED: "abgebrochen",
};

export async function TranscriptPanel({ actor, fileId, topicId, version, playerId }: { actor: Actor; fileId: string; topicId: string | null; version?: number; playerId: string }) {
  const v = await getTranscriptView(actor, fileId, version);
  if (!v.media) return null;
  const t = v.transcript;
  const open = t?.state === "QUEUED" || t?.state === "RUNNING" || t?.state === "WAITING";
  const canStart = v.canEdit && !open && !v.setupProblem;
  const state = t?.state ?? "NONE";
  return (
    <section className="card flex flex-col gap-3" data-testid="transcript" data-state={state}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Transkript</h2>
        {t && (
          <Badge tone="outline" data-testid="transcript-state">
            {STATE_LABEL[t.state]}
          </Badge>
        )}
        <HelpLink to="transkript" compact label="Wie funktioniert das Transkript?" className="ml-auto" />
      </div>

      {!t && <p className="text-sm text-muted">Noch kein Transkript{v.stale ? " für diese Version" : ""}.</p>}
      {t?.state === "QUEUED" && (
        <p className="text-sm" data-testid="transcript-queued">
          Eingereiht{v.queuePosition && v.queuePosition > 1 ? ` — Position ${v.queuePosition} in der Warteschlange` : " — beginnt gleich"}.
        </p>
      )}
      {t?.state === "RUNNING" && (
        <div className="flex flex-col gap-1 text-sm" data-testid="transcript-running">
          <p>
            Wird transkribiert{t.progress !== null ? ` … ${t.progress} %` : " …"}
            {t.durationSeconds ? ` (Aufnahme ${formatClock(t.durationSeconds)})` : ""}
          </p>
          {t.progress !== null && <progress className="h-2 w-full max-w-md" max={100} value={t.progress} aria-label="Fortschritt" />}
        </div>
      )}
      {t?.state === "WAITING" && (
        <p className="text-sm text-muted" data-testid="transcript-waiting">
          Wartet, bis der KI-Endpunkt wieder erreichbar ist — wird dann nachgeholt.
        </p>
      )}
      {t?.state === "FAILED" && (
        <p className="text-sm text-danger" data-testid="transcript-error">
          Nicht transkribiert: {t.error ?? "unbekannter Fehler"}
        </p>
      )}
      {t?.state === "CANCELED" && <p className="text-sm text-muted">Abgebrochen.</p>}

      {t?.state === "DONE" &&
        (t.segments.length > 0 ? (
          <>
            <TranscriptText segments={t.segments} playerId={playerId} />
            <p className="text-xs text-muted" data-testid="transcript-origin">
              {originLine(t)}
              {t.language ? ` Sprache: ${t.language}.` : ""}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted">{t.error ?? "Keine Sprache erkannt."}</p>
        ))}

      {v.stale && (
        <details className="text-sm" data-testid="transcript-stale">
          <summary className="cursor-pointer text-muted max-md:min-h-11">
            Veraltet: Transkript von Version {v.stale.version} ({formatDateTime(v.stale.finishedAt ?? v.stale.requestedAt)})
          </summary>
          <div className="mt-2">
            <TranscriptText segments={v.stale.segments} />
          </div>
        </details>
      )}

      {v.canEdit && v.setupProblem && !open && (
        <p className="text-sm text-muted" data-testid="transcript-setup">
          Transkribieren ist hier nicht eingerichtet: {v.setupProblem}
        </p>
      )}
      {canStart && v.endpointName && v.way === "endpoint" && (
        <p className={`rounded-md border p-2 text-xs ${v.external ? "border-danger/40 bg-danger/5" : "border-line bg-bg"}`} role="note" data-testid="transcript-privacy">
          {v.external
            ? `Die Aufnahme wird zum Transkribieren an „${v.endpointName}“ übertragen (fremder Dienst — dort gelten die Bedingungen des Anbieters).`
            : `Die Aufnahme wird zum Transkribieren an „${v.endpointName}“ im eigenen Netz gesendet.`}
        </p>
      )}

      {/* Das Transkript selbst zeigt der öffentliche Link nicht, die Notiz daraus schon. */}
      {v.canWrite && t?.state === "DONE" && t.segments.length > 0 && <PublicTopicNoticeAt topicId={topicId} />}
      {(canStart || (v.canEdit && open) || (v.canWrite && t?.state === "DONE" && t.segments.length > 0)) && (
        <div className="flex flex-wrap gap-2">
          {canStart && (
            <ActionForm
              action={requestTranscriptionAction.bind(null, fileId)}
              submitLabel={t?.state === "DONE" || t?.state === "FAILED" ? "Neu transkribieren" : "Transkribieren"}
              submitClassName={t?.state === "DONE" ? "btn" : "btn-primary"}
              className="inline-flex"
              confirm={t?.state === "DONE" ? "Das vorhandene Transkript wird ersetzt. Neu transkribieren?" : undefined}
            >
              {null}
            </ActionForm>
          )}
          {v.canEdit && open && (
            <ActionForm action={cancelTranscriptionAction.bind(null, fileId)} submitLabel="Abbrechen" submitClassName="btn" className="inline-flex">
              {null}
            </ActionForm>
          )}
          {v.canWrite && t?.state === "DONE" && t.segments.length > 0 && (
            <ActionForm action={transcriptToNoteAction.bind(null, fileId, version ?? null)} submitLabel="Als Notiz übernehmen" submitClassName="btn" className="inline-flex">
              {null}
            </ActionForm>
          )}
        </div>
      )}
      <AutoRefresh active={open && t?.state !== "WAITING"} intervalMs={4000} />
    </section>
  );
}
