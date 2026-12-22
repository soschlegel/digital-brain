import type { Metadata } from "next";

import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { PlacePicker } from "@/components/places/place-picker";
import { requirePageActor } from "@/lib/auth/session";
import { captureVoiceAvailable, getCaptureInbox } from "@/lib/capture/settings";
import { loadWritableChoices } from "@/lib/places/choices";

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
