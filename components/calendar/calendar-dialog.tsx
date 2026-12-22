"use client";

import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState, useTransition } from "react";

import { dismissCalendarAction, recordCalendarAction } from "@/app/(app)/projekte/calendar-actions";
import type { ActionState } from "@/lib/action";
import type { CalendarEventInput } from "@/lib/calendar/event";
// Ohne zod: dessen eval-Probe löste im Browser die CSP aus.
import { checkEvent, googleCalendarUrl } from "@/lib/calendar/links";

export type DialogEvent = { title: string; date: string; allDay: boolean; startTime: string | null; durationMinutes: number; description: string };

/** Weg 2 (direkt eintragen) — nur wenn eingeschaltet; sonst null. */
export type DirectWay =
  | { state: "ready"; calendarName: string; action: (event: CalendarEventInput) => Promise<ActionState & { eventUrl?: string }> }
  | { state: "not-connected" | "no-target"; settingsHref: string }
  | null;

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240, 480];

function label(min: number): string {
  if (min < 60) return `${min} Minuten`;
  const h = min / 60;
  return `${String(h).replace(".", ",")} ${h === 1 ? "Stunde" : "Stunden"}`;
}

/**
 * „In den Kalender“: kleiner Bestätigungsdialog mit änderbarem Titel, Datum,
 * Uhrzeit bzw. ganztägig, Dauer und Beschreibung. Eingetragen wird erst hier:
 * Weg 1 öffnet den vorausgefüllten Google-Link (neuer Tab bzw. Kalender-App)
 * oder lädt eine .ics-Datei; Weg 2 legt den Termin direkt an. Danach merkt
 * sich die App den Vorschlag als „Im Kalender“.
 */
export function CalendarDialog({
  subject,
  suggestionKey,
  initial,
  direct,
  buttonLabel = "In den Kalender",
  buttonClassName = "btn",
  buttonTitle,
  canDismiss = false,
}: {
  /** Notiz-Id bzw. `file:<id>`/`bookmark:<id>` (lib/calendar/source-entries.ts). */
  subject: string;
  suggestionKey: string;
  initial: DialogEvent;
  direct: DirectWay;
  /** Inhalt des Knopfs — auch ein Symbol mit Text nur für Bildschirmleser. */
  buttonLabel?: React.ReactNode;
  buttonClassName?: string;
  buttonTitle?: string;
  canDismiss?: boolean;
}) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [title, setTitle] = useState(initial.title);
  const [date, setDate] = useState(initial.date);
  const [allDay, setAllDay] = useState(initial.allDay);
  const [time, setTime] = useState(initial.startTime ?? "09:00");
  const [duration, setDuration] = useState(initial.allDay ? 60 : initial.durationMinutes);
  const [description, setDescription] = useState(initial.description);
  const [message, setMessage] = useState<{ ok: boolean; text: string; href?: string } | null>(null);
  const [pending, start] = useTransition();

  const parsed = useMemo(
    () => checkEvent({ title, date, allDay, startTime: allDay ? undefined : time, durationMinutes: allDay ? 1440 : duration, description }),
    [title, date, allDay, time, duration, description],
  );
  const event = parsed.ok ? parsed.event : null;
  const googleHref = event ? googleCalendarUrl(event) : undefined;
  const icsHref = event
    ? `/api/kalender/ics?${new URLSearchParams({
        title: event.title,
        date: event.date,
        allDay: event.allDay ? "1" : "0",
        ...(event.allDay ? {} : { time: event.startTime!, dur: String(event.durationMinutes) }),
        desc: event.description,
      }).toString()}`
    : undefined;
  const durations = DURATIONS.includes(duration) ? DURATIONS : [...DURATIONS, duration].sort((a, b) => a - b);

  const remember = (way: "LINK" | "ICS") => {
    if (!event) return;
    start(async () => {
      const r = await recordCalendarAction(subject, suggestionKey, way, event);
      setMessage(r.ok ? { ok: true, text: way === "LINK" ? "Google Kalender geöffnet — dort speichern." : ".ics-Datei geladen." } : { ok: false, text: r.error ?? "Fehler." });
      router.refresh();
    });
  };

  return (
    <>
      <button type="button" className={buttonClassName} title={buttonTitle} onClick={() => ref.current?.showModal()} data-testid="calendar-open">
        {buttonLabel}
      </button>
      <dialog
        ref={ref}
        aria-labelledby={`${id}-h`}
        className="w-[min(32rem,calc(100vw-2rem))] max-w-none rounded-lg border border-line bg-surface p-0 text-ink backdrop:bg-black/40"
        data-testid="calendar-dialog"
      >
        <form method="dialog" className="flex flex-col gap-3 p-4" onSubmit={(e) => e.preventDefault()}>
          <h2 id={`${id}-h`} className="text-lg font-semibold">
            Termin eintragen
          </h2>
          <div>
            <label className="label" htmlFor={`${id}-title`}>
              Titel
            </label>
            <input id={`${id}-title`} className="input" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor={`${id}-date`}>
                Datum
              </label>
              <input id={`${id}-date`} type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor={`${id}-time`}>
                Uhrzeit
              </label>
              <input id={`${id}-time`} type="time" className="input" value={time} disabled={allDay} onChange={(e) => setTime(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
              Ganztägig
            </label>
            <label className="flex items-center gap-2 text-sm" htmlFor={`${id}-dur`}>
              Dauer
              <select id={`${id}-dur`} className="input w-auto" value={duration} disabled={allDay} onChange={(e) => setDuration(Number(e.target.value))}>
                {durations.map((d) => (
                  <option key={d} value={d}>
                    {label(d)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div>
            <label className="label" htmlFor={`${id}-desc`}>
              Beschreibung
            </label>
            <textarea id={`${id}-desc`} className="input" rows={4} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          {!parsed.ok && (
            <p role="alert" className="text-sm text-danger">
              {parsed.error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={googleHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={!event}
              className="btn-primary aria-disabled:pointer-events-none aria-disabled:opacity-50"
              data-testid="calendar-google-link"
              onClick={() => remember("LINK")}
            >
              In Google Kalender öffnen ↗
            </a>
            <a href={icsHref} download aria-disabled={!event} className="btn aria-disabled:pointer-events-none aria-disabled:opacity-50" data-testid="calendar-ics" onClick={() => remember("ICS")}>
              .ics herunterladen
            </a>
            {direct?.state === "ready" && (
              <button
                type="button"
                className="btn"
                disabled={!event || pending}
                data-testid="calendar-direct"
                onClick={() =>
                  event &&
                  start(async () => {
                    const r = await direct.action(event);
                    setMessage(r.ok ? { ok: true, text: r.message ?? "Eingetragen.", href: r.eventUrl } : { ok: false, text: r.error ?? "Fehler." });
                    router.refresh();
                  })
                }
              >
                {pending ? "Trägt ein…" : `Direkt eintragen in „${direct.calendarName}“`}
              </button>
            )}
            <button type="button" className="btn ml-auto" onClick={() => ref.current?.close()}>
              Schließen
            </button>
          </div>
          {direct && direct.state !== "ready" && (
            <p className="text-xs text-muted" data-testid="calendar-direct-hint">
              Direkt eintragen:{" "}
              <a href={direct.settingsHref} className="link">
                {direct.state === "not-connected" ? "Google-Konto verbinden" : "Zielkalender für diesen Ort wählen"}
              </a>{" "}
              (Einstellungen → Kalender).
            </p>
          )}
          {message && (
            <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-muted" : "text-danger"}`} data-testid="calendar-message">
              {message.text}
              {message.href && (
                <>
                  {" "}
                  <a href={message.href} target="_blank" rel="noopener noreferrer" className="link">
                    Termin öffnen ↗
                  </a>
                </>
              )}
            </p>
          )}
          {canDismiss && (
            <button
              type="button"
              className="link self-start text-sm"
              data-testid="calendar-dismiss-dialog"
              onClick={() =>
                start(async () => {
                  await dismissCalendarAction(subject, suggestionKey, false);
                  ref.current?.close();
                  router.refresh();
                })
              }
            >
              Kein Termin — Hinweis ausblenden
            </button>
          )}
        </form>
      </dialog>
    </>
  );
}
