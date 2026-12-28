/**
 * Abschnitt „Transkript“ auf der Detailseite eines Links, der ein
 * YouTube-Video ist: vorhandene Untertitel holen (ab Bearbeitungsrecht, nur
 * bei eingeschaltetem „Links abrufen“), Sprachwahl, Fehler, Text mit
 * Zeitmarken (öffnen das Video bei YouTube an der Stelle), „Kopieren“,
 * „Als Notiz übernehmen“. Rechte prüft der Dienst (lib/bookmarks/transcript.ts).
 *
 * Der Text stammt von YouTube (fremder Inhalt): nur als Text, nie als HTML.
 */
import { bookmarkTranscriptToNoteAction, fetchBookmarkTranscriptAction } from "@/app/(app)/projekte/bookmark-actions";
import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { formatDateTime } from "@/components/labels";
import { PublicTopicNoticeAt } from "@/components/shares/public-topic-notice-at";
import { TranscriptText } from "@/components/transcription/transcript-text";
import { Badge } from "@/components/ui/badge";
import type { Actor } from "@/lib/access";
import { getBookmarkTranscript, YOUTUBE_FETCH_DISABLED, youtubeOriginLine } from "@/lib/bookmarks/transcript";
import { chooseTrack, trackLabel } from "@/lib/bookmarks/youtube";

export async function BookmarkTranscriptPanel({ actor, bookmarkId, topicId }: { actor: Actor; bookmarkId: string; topicId: string | null }) {
  const v = await getBookmarkTranscript(actor, bookmarkId);
  if (!v.videoId) return null;
  const t = v.transcript;
  const state = t ? "done" : v.error ? "error" : "none";
  const canFetch = v.canFetch && v.enabled;
  const preset = chooseTrack(v.tracks);
  const currentId = t ? v.tracks.find((x) => x.language === t.language && x.kind === t.kind)?.id : undefined;
  return (
    <section className="card flex min-w-0 flex-col gap-3" data-testid="bookmark-transcript" data-state={state}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">Transkript</h3>
        {t && (
          <Badge tone="outline" data-testid="bookmark-transcript-kind">
            {t.kind === "AUTO" ? "automatisch erzeugt" : "Untertitel des Kanals"}
          </Badge>
        )}
        <HelpLink to="linkTranskript" compact label="Wie funktioniert das Transkript?" className="ml-auto" />
      </div>

      {!t && !v.error && <p className="text-sm text-muted">Noch kein Transkript. Geholt werden nur die Untertitel, die das Video bei YouTube schon hat (auch automatisch erzeugte) — das Video selbst wird nicht geladen.</p>}

      {v.error && (
        <p className="break-words text-sm text-danger" data-testid="bookmark-transcript-error">
          {v.error.message}
          {v.error.at ? <span className="text-muted"> ({formatDateTime(v.error.at)})</span> : null}
        </p>
      )}

      {t && t.segments.length > 0 && (
        <>
          <TranscriptText segments={t.segments} youtubeVideoId={t.videoId} />
          <p className="text-xs text-muted" data-testid="bookmark-transcript-origin">
            {youtubeOriginLine(t)} Die Zeitmarken öffnen das Video bei YouTube an der Stelle.
          </p>
        </>
      )}

      {v.canFetch && !v.enabled && (
        <p className="text-sm text-muted" data-testid="bookmark-transcript-disabled">
          {YOUTUBE_FETCH_DISABLED}
        </p>
      )}
      {v.archived && <p className="text-sm text-muted">Das Projekt ist archiviert — Transkripte können nicht geholt werden.</p>}

      {/* Das Transkript selbst zeigt der öffentliche Link nicht, die Notiz daraus schon. */}
      {v.canWrite && t && t.segments.length > 0 && <PublicTopicNoticeAt topicId={topicId} />}
      {(canFetch || (v.canWrite && t)) && (
        <div className="flex flex-wrap items-start gap-2">
          {canFetch && (
            <ActionForm
              action={fetchBookmarkTranscriptAction.bind(null, bookmarkId)}
              submitLabel={t ? "Erneut von YouTube holen" : "Transkript von YouTube holen"}
              submitClassName={t ? "btn" : "btn-primary"}
              className="flex flex-wrap items-end gap-2"
              resetOnSuccess={false}
              confirm={t ? "Das vorhandene Transkript wird ersetzt. Erneut holen?" : undefined}
            >
              {v.tracks.length > 0 && (
                <div>
                  <label htmlFor="bookmark-transcript-track" className="label">
                    Sprache
                  </label>
                  <select id="bookmark-transcript-track" name="track" className="input" defaultValue={currentId ?? ""} data-testid="bookmark-transcript-track">
                    <option value="">Vorgabe{preset ? ` — ${trackLabel(preset)}` : ""}</option>
                    {v.tracks.map((x) => (
                      <option key={x.id} value={x.id}>
                        {trackLabel(x)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </ActionForm>
          )}
          {v.canWrite && t && t.segments.length > 0 && (
            <ActionForm action={bookmarkTranscriptToNoteAction.bind(null, bookmarkId)} submitLabel="Als Notiz übernehmen" submitClassName="btn" className="inline-flex">
              {null}
            </ActionForm>
          )}
        </div>
      )}
    </section>
  );
}
