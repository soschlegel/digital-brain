"use client";

import Link from "next/link";
import { startTransition, useActionState, useState } from "react";

import type { MailImportState } from "@/app/(app)/posteingang/actions";
import { SubmitButton } from "@/components/action-form";
import { PublicTopicNotice } from "@/components/shares/public-topic-notice";
import { PlacePicker, type PickerProject } from "@/components/places/place-picker";

type Props = {
  action: (state: MailImportState, form: FormData) => Promise<MailImportState>;
  targets: Array<{ value: string; label: string }>;
  /** Dieselben Ziele für die Ortswahl. */
  places: PickerProject[];
  defaultTarget: string;
  defaultTitle: string;
  /** Anhänge des Verlaufs ohne Dubletten; `key` = Prüfwert der Bytes. */
  attachments: Array<{ key: string; name: string; sizeLabel: string; inline: boolean; signature: boolean; occurrences: number }>;
  /** Mails im Verlauf (1 = einzelne Mail). */
  mailCount: number;
  /** Schon teilweise übernommen: Notiz, an die neue Mails angehängt werden können. */
  appendNote: { noteId: string; at: string; newMails: number; /** Die Notiz liegt in einem öffentlich geteilten Topic. */ publicTopic: boolean } | null;
};

function formatAt(iso: string): string {
  return new Date(iso).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
}

/**
 * „Übernehmen“: Ziel (nur Orte mit Schreibrecht), Titel, Anhänge (ohne
 * Dubletten, Signaturbilder abgewählt). Ist alles schon übernommen, kommt der
 * Hinweis mit Link zur Notiz — „Trotzdem erneut übernehmen“ legt ausdrücklich
 * eine weitere an. Ist ein Verlauf nur teilweise übernommen, gibt es
 * „Neue Mails zur Notiz hinzufügen“ neben „Als neue Notiz übernehmen“.
 */
export function MailImportForm({ action, targets, places, defaultTarget, defaultTitle, attachments, mailCount, appendNote }: Props) {
  const [state, formAction, pending] = useActionState(action, { ok: false });
  const [stale, setStale] = useState(false);
  const showError = !!state.error && !stale;
  const duplicate = !stale ? state.duplicate : undefined;
  const partial = !stale ? state.partial : undefined;
  // Vorhandene Notiz zum Anhängen: aus der Seite oder aus der Antwort „teilweise“.
  const append = appendNote ?? (partial?.notes[0] ? { noteId: partial.notes[0].noteId, at: partial.notes[0].at, newMails: partial.newMails, publicTopic: partial.publicTopic } : null);
  const what = mailCount > 1 ? "Diesen Verlauf" : "Diese Mail";

  return (
    <form
      action={formAction}
      className="flex flex-col gap-3"
      data-testid="mail-import-form"
      onChange={() => setStale(true)}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        setStale(false);
        const submitter = (e.nativeEvent as SubmitEvent).submitter;
        const data = new FormData(e.currentTarget, submitter instanceof HTMLElement ? submitter : null);
        startTransition(() => formAction(data));
      }}
    >
      {append && (
        <div role="status" className="rounded-md border border-line bg-accent-50 p-3 text-sm" data-testid="mail-import-partial">
          <p>
            {what} hast du schon teilweise übernommen ({formatAt(append.at)}):{" "}
            <Link href={`/verweis/notiz/${encodeURIComponent(append.noteId)}`} className="link">
              Notiz öffnen
            </Link>
            . {append.newMails === 1 ? "1 Mail ist neu." : `${append.newMails} Mails sind neu.`}
          </p>
          <input type="hidden" name="noteId" value={append.noteId} />
          {append.publicTopic && <PublicTopicNotice edit className="mt-2" />}
          <p className="mt-2">
            <button type="submit" name="mode" value="append" className="btn-primary" disabled={pending} data-testid="mail-import-append">
              Neue Mails zur Notiz hinzufügen
            </button>
          </p>
          <p className="mt-1 text-xs text-muted">Oder unten als neue Notiz übernehmen, dann mit allen Mails.</p>
        </div>
      )}
      <PlacePicker
        id="mail-import-target"
        name="target"
        label="Ziel"
        projects={places}
        defaultValue={defaultTarget}
        // Neues Ziel = Meldung von vorher gilt nicht mehr (wie onChange des Formulars).
        onChange={() => setStale(true)}
        testId="mail-import-target"
        fallback={
          <div>
            <label htmlFor="mail-import-target" className="label">
              Ziel
            </label>
            <select id="mail-import-target" name="target" className="input" defaultValue={defaultTarget} required>
              {targets.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        }
      />
      <div>
        <label htmlFor="mail-import-title" className="label">
          Titel der Notiz
        </label>
        <input id="mail-import-title" name="title" className="input" maxLength={200} defaultValue={defaultTitle} />
      </div>
      {attachments.length > 0 && (
        <fieldset className="flex flex-col gap-1">
          <legend className="label">Anhänge als Dateien übernehmen{mailCount > 1 ? " (aus allen Mails, doppelte nur einmal)" : ""}</legend>
          {attachments.map((a) => (
            <label key={a.key} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" name="attachment" value={a.key} defaultChecked={!a.signature} className="h-5 w-5" />
              <span className="[overflow-wrap:anywhere]">{a.name}</span>
              <span className="text-muted">
                ({a.sizeLabel}
                {a.inline ? ", im Text eingebettet" : a.signature ? ", vermutlich Signatur oder Logo" : ""}
                {a.occurrences > 1 ? `, in ${a.occurrences} Mails` : ""})
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {duplicate && duplicate.length > 0 && (
        <div role="status" className="rounded-md border border-line bg-accent-50 p-3 text-sm" data-testid="mail-import-duplicate">
          <p>
            {what} hast du schon übernommen ({formatAt(duplicate[0].at)}):{" "}
            <Link href={`/verweis/notiz/${encodeURIComponent(duplicate[0].noteId)}`} className="link">
              Notiz öffnen
            </Link>
            {duplicate.length > 1 ? ` (insgesamt ${duplicate.length} Notizen)` : ""}.
          </p>
          <p className="mt-2">
            <button type="submit" name="again" value="1" className="btn" disabled={pending}>
              Trotzdem erneut übernehmen
            </button>
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {append ? (
          <button type="submit" name="again" value="1" className="btn" disabled={pending} data-testid="mail-import-new">
            Als neue Notiz übernehmen
          </button>
        ) : (
          <SubmitButton label="Als Notiz übernehmen" pending={pending} />
        )}
        {pending && <span className="text-sm text-muted">Wird übernommen …</span>}
        {showError && (
          <span role="alert" className="text-sm text-danger" data-testid="mail-import-error">
            {state.error}
          </span>
        )}
      </div>
    </form>
  );
}
