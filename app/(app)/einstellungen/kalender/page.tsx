import type { Metadata } from "next";

import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { formatDateTime } from "@/components/labels";
import { requirePageActor } from "@/lib/auth/session";
import { GoogleError, type GoogleCalendar } from "@/lib/calendar/google/client";
import { googleCalendarAvailability } from "@/lib/calendar/google/config";
import { CONNECT_ERROR_TEXT, getGoogleConnection, listCalendarPlaces, listMyCalendars, type ConnectErrorCode } from "@/lib/calendar/google/service";

import { disconnectGoogleAction, setCalendarTargetAction } from "./actions";

export const metadata: Metadata = { title: "Kalender" };

/**
 * Google Kalender (Weg 2): Konto verbinden/trennen und je Ort den eigenen
 * Zielkalender wählen. Ohne Einrichtung durch einen Admin nur ein Hinweis.
 */
export default async function CalendarSettingsPage({ searchParams }: { searchParams: Promise<{ fehler?: string; verbunden?: string }> }) {
  const actor = await requirePageActor();
  const av = await googleCalendarAvailability();
  const sp = await searchParams;
  const errorText = typeof sp.fehler === "string" && sp.fehler in CONNECT_ERROR_TEXT ? CONNECT_ERROR_TEXT[sp.fehler as ConnectErrorCode] : null;

  if (!av.available) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold">Kalender</h1>
        <p className="card text-sm" data-testid="calendar-not-set-up">
          Direktes Eintragen in Google Kalender ist auf dieser Instanz noch nicht eingerichtet. Termine aus Notizen kannst du trotzdem über den
          Google-Link oder als .ics-Datei übernehmen.
        </p>
      </div>
    );
  }

  const conn = await getGoogleConnection(actor);
  let calendars: GoogleCalendar[] = [];
  let listError: string | null = null;
  if (conn?.status === "CONNECTED") {
    try {
      calendars = await listMyCalendars(actor);
    } catch (err) {
      listError = err instanceof GoogleError ? err.message : "Kalender ließen sich nicht laden.";
    }
  }
  const places = conn ? await listCalendarPlaces(actor) : [];
  const fresh = await getGoogleConnection(actor);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Kalender</h1>
          <HelpLink to="kalenderVerbinden" />
        </div>
        <p className="muted">Termine aus Notizen direkt in deinen Google Kalender eintragen — immer erst nach deiner Bestätigung.</p>
      </div>

      {sp.verbunden === "1" && !errorText && (
        <p role="status" className="card text-sm" data-testid="calendar-connected-notice">
          Google-Konto verbunden.
        </p>
      )}
      {errorText && (
        <p role="alert" className="card text-sm text-danger" data-testid="calendar-error">
          {errorText}
        </p>
      )}

      <section className="card flex flex-col gap-3" data-testid="calendar-connection">
        <h2 className="font-semibold">Google-Konto</h2>
        {!fresh ? (
          <>
            <p className="text-sm">
              Nicht verbunden. Die App fragt bei Google nur die Liste deiner Kalender und das Anlegen von Terminen an — unabhängig davon, wie du dich
              anmeldest.
            </p>
            <p>
              <a href="/api/kalender/google/verbinden" className="btn-primary" data-testid="calendar-connect">
                Google-Konto verbinden
              </a>
            </p>
          </>
        ) : (
          <>
            <p className="text-sm" data-testid="calendar-connection-status">
              {fresh.status === "CONNECTED" ? "Verbunden" : "Getrennt (bei Google widerrufen oder abgelaufen)"}
              {fresh.accountEmail ? ` mit ${fresh.accountEmail}` : ""} · seit {formatDateTime(fresh.connectedAt)}
            </p>
            {fresh.status !== "CONNECTED" && (
              <p>
                <a href="/api/kalender/google/verbinden" className="btn-primary" data-testid="calendar-connect">
                  Neu verbinden
                </a>
              </p>
            )}
            <ActionForm action={disconnectGoogleAction} submitLabel="Trennen" submitClassName="btn-danger" confirm="Google-Konto trennen? Der Zugriff wird bei Google widerrufen.">
              {null}
            </ActionForm>
          </>
        )}
        {listError && (
          <p role="alert" className="text-sm text-danger" data-testid="calendar-list-error">
            {listError}
          </p>
        )}
      </section>

      {fresh?.status === "CONNECTED" && calendars.length > 0 && (
        <section className="card flex flex-col gap-3" data-testid="calendar-targets">
          <h2 className="font-semibold">Zielkalender je Ort</h2>
          <p className="text-sm muted">
            Jede Person wählt hier ihren eigenen Zielkalender, weil Termine mit ihrem verbundenen Google-Konto angelegt werden — einen gemeinsamen
            Familienkalender, auf den ihr beide Schreibrecht habt, könnt ihr beide auswählen. Ohne Wahl am Topic gilt die des Projekts.
          </p>
          <ul className="flex flex-col divide-y divide-line">
            {places.map((p) => (
              <li key={p.key} className="flex flex-wrap items-center gap-3 py-2" data-testid="calendar-target">
                <span className="min-w-48 flex-1 text-sm [overflow-wrap:anywhere]">{p.label}</span>
                <ActionForm action={setCalendarTargetAction.bind(null, { projectId: p.projectId, topicId: p.topicId })} submitLabel="Speichern" submitClassName="btn" className="flex flex-wrap items-center gap-2" resetOnSuccess={false}>
                  <select name="calendarId" defaultValue={p.target?.calendarId ?? ""} className="input w-auto max-w-full" aria-label={`Zielkalender für ${p.label}`}>
                    <option value="">{p.topicId ? "— wie Projekt —" : "— keiner —"}</option>
                    {calendars.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.summary}
                        {c.primary ? " (Hauptkalender)" : ""}
                      </option>
                    ))}
                  </select>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
