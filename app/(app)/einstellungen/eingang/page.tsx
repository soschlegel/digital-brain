import type { Metadata } from "next";
import Link from "next/link";

import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { PlacePicker } from "@/components/places/place-picker";
import { requirePageActor } from "@/lib/auth/session";
import { captureVoiceAvailable, getCaptureInbox } from "@/lib/capture/settings";
import { bookmarkHref, fileHref, noteHref } from "@/lib/content/links";
import { inboxSummaryAt } from "@/lib/inbox/service";
import { loadWritableChoices } from "@/lib/places/choices";
import { markAllInboxReviewedAction } from "@/app/(app)/projekte/inbox-actions";

import { setCaptureInboxAction } from "./actions";

export const metadata: Metadata = { title: "Schnelleingang" };

/**
 * Einstellungen → Schnelleingang (docs/komponenten/schnelleingang.md): ein
 * fester Ort, in den „Neu“, Teilen und Sprachnotizen ohne Rückfrage
 * schreiben. Wählbar sind nur Orte mit Schreibrecht (lib/access); gilt der
 * gespeicherte Ort nicht mehr, steht hier warum — die App fragt dann wie
 * bisher nach dem Ort.
 */
export default async function CaptureSettingsPage() {
  const actor = await requirePageActor();
  const [inbox, places] = await Promise.all([getCaptureInbox(actor), loadWritableChoices(actor, "colon")]);
  const voice = await captureVoiceAvailable(inbox);
  const review = inbox.state === "ok" ? await inboxSummaryAt(actor, { projectId: inbox.projectId, topicId: inbox.topicId }) : null;
  const place = inbox.state === "ok" ? { projectSlug: inbox.projectSlug, topicSlug: inbox.topicSlug } : null;
  const newTotal = review ? review.newCounts.note + review.newCounts.link + review.newCounts.file : 0;

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Schnelleingang</h1>
          <HelpLink to="eingang" />
        </div>
        <p className="muted">
          Ein fester Ort für schnelle Gedanken, zum Beispiel ein Topic „Braindump“. Mit Eingang landen „Neu“, Geteiltes vom Handy und Sprachnotizen direkt dort —
          ohne Frage nach Titel oder Ort. Einsortieren kannst du später.
        </p>
      </div>

      <section className="card flex flex-col gap-3" data-testid="capture-settings">
        <h2 className="font-semibold">Eingang</h2>
        {inbox.state === "ok" ? (
          <p data-testid="capture-current">
            Alles Schnelle landet in <strong>„{inbox.label}“</strong>.
          </p>
        ) : inbox.state === "unavailable" ? (
          <p role="alert" className="rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger" data-testid="capture-unavailable">
            Dein Eingang gilt gerade nicht: {inbox.reason} Bis du einen anderen Ort wählst, fragt die App wie bisher nach dem Ort.
          </p>
        ) : (
          <p className="muted" data-testid="capture-current">
            Kein fester Eingang — die App fragt bei jeder Notiz und jedem Teilen nach dem Ort.
          </p>
        )}
        {places.length === 0 ? (
          <p className="muted">Du hast nirgends Schreibrecht — einen Eingang kannst du erst wählen, wenn du in einem Projekt schreiben darfst.</p>
        ) : (
          <ActionForm action={setCaptureInboxAction} submitLabel="Als Eingang speichern" submitClassName="btn-primary w-full sm:w-auto" resetOnSuccess={false}
            extraButtons={
              inbox.state !== "none" ? (
                <button type="submit" name="clear" value="1" className="btn w-full sm:w-auto" data-testid="capture-clear">
                  Keinen festen Eingang
                </button>
              ) : null
            }
          >
            <PlacePicker
              id="capture-target"
              name="target"
              label="Ort"
              projects={places}
              defaultValue={inbox.state === "ok" ? inbox.target : undefined}
              testId="capture-target"
            />
          </ActionForm>
        )}
      </section>

      {review && place && (
        <section className="card flex flex-col gap-3 text-sm" data-testid="inbox-review">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Eingang durchsehen</h2>
            <HelpLink to="eingangDurchsehen" />
          </div>
          <p>
            Was im Eingang landet, gilt als <strong>neu</strong>, bis du oder dein KI-Assistent es als gesichtet markiert oder an einen anderen Ort verschiebt.{" "}
            <HelpLink to="eingangKi" label="Mit KI-Assistent durchsehen" className="text-sm" />
          </p>
          {newTotal === 0 ? (
            <p className="muted" data-testid="inbox-review-count">
              Nichts Neues im Eingang.
            </p>
          ) : (
            <p data-testid="inbox-review-count">
              {newTotal === 1 ? "1 neuer Eintrag" : `${newTotal} neue Einträge`} im Eingang:{" "}
              {(
                [
                  ["note", review.newCounts.note, review.newCounts.note === 1 ? "Notiz" : "Notizen", noteHref(place)],
                  ["link", review.newCounts.link, review.newCounts.link === 1 ? "Link" : "Links", bookmarkHref(place)],
                  ["file", review.newCounts.file, review.newCounts.file === 1 ? "Datei" : "Dateien", fileHref(place)],
                ] as const
              )
                .filter(([, n]) => n > 0)
                .map(([k, n, word, href], i) => (
                  <span key={k}>
                    {i > 0 && " · "}
                    <Link href={`${href}?eingang=neu`} className="link inline-flex min-h-11 items-center sm:min-h-0">
                      {n} {word}
                    </Link>
                  </span>
                ))}
            </p>
          )}
          {newTotal > 0 && (
            <ActionForm
              action={markAllInboxReviewedAction}
              submitLabel="Alles bisherige als gesichtet markieren"
              submitClassName="btn w-full sm:w-auto"
              confirm={`${newTotal === 1 ? "Den neuen Eintrag" : `Alle ${newTotal} neuen Einträge`} als gesichtet markieren? Was danach kommt, ist wieder neu.`}
            >
              {null}
            </ActionForm>
          )}
        </section>
      )}

      <section className="card flex flex-col gap-2 text-sm" data-testid="capture-voice">
        <h2 className="font-semibold">Sprachnotizen</h2>
        {inbox.state !== "ok" ? (
          <p className="muted">Mit einem Eingang erscheint in der Schnelleingabe ein Mikrofonknopf — sofern dort eine Transkription eingerichtet ist.</p>
        ) : voice ? (
          <p>
            Am Eingang ist eine Transkription eingerichtet: In der Schnelleingabe steht ein Mikrofonknopf. Die Aufnahme wird als Audiodatei abgelegt und in Text
            umgewandelt; daraus entsteht eine Notiz.
          </p>
        ) : (
          <p className="muted" data-testid="capture-voice-missing">
            Sprachnotizen brauchen eine eingerichtete Transkription am Eingang (KI-Endpunkt mit Transkription oder Transkription auf dem Server, siehe „KI-Auswertung“
            des Orts bzw. Administration). Bis dahin gibt es keinen Mikrofonknopf.
          </p>
        )}
      </section>
    </div>
  );
}
