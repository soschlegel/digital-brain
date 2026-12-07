"use client";

import Link from "next/link";
import { startTransition, useActionState, useState } from "react";

import type { MailImportState } from "@/app/(app)/posteingang/actions";
import { SubmitButton } from "@/components/action-form";
import { PlacePicker, type PickerProject } from "@/components/places/place-picker";

type Props = {
  action: (state: MailImportState, form: FormData) => Promise<MailImportState>;
  targets: Array<{ value: string; label: string }>;
  /** Dieselben Ziele für die Ortswahl. */
  places: PickerProject[];
  defaultTarget: string;
  defaultTitle: string;
  attachments: Array<{ index: number; name: string; sizeLabel: string; inline: boolean }>;
};

function formatAt(iso: string): string {
  return new Date(iso).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
}

/**
 * „Übernehmen“: Ziel (nur Orte mit Schreibrecht), Titel, Anhänge. Ist die
 * Mail schon übernommen, kommt zuerst der Hinweis mit Link zur Notiz —
 * „Trotzdem erneut übernehmen“ legt ausdrücklich eine weitere an.
 */
export function MailImportForm({ action, targets, places, defaultTarget, defaultTitle, attachments }: Props) {
  const [state, formAction, pending] = useActionState(action, { ok: false });
  const [stale, setStale] = useState(false);
  const showError = !!state.error && !stale;
  const duplicate = !stale ? state.duplicate : undefined;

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
          <legend className="label">Anhänge als Dateien übernehmen</legend>
          {attachments.map((a) => (
            <label key={a.index} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" name="attachment" value={a.index} defaultChecked={!a.inline} className="h-5 w-5" />
              <span className="[overflow-wrap:anywhere]">{a.name}</span>
              <span className="text-muted">
                ({a.sizeLabel}
                {a.inline ? ", im Text eingebettet" : ""})
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {duplicate && duplicate.length > 0 && (
        <div role="status" className="rounded-md border border-line bg-accent-50 p-3 text-sm" data-testid="mail-import-duplicate">
          <p>
            Diese Mail hast du schon übernommen ({formatAt(duplicate[0].at)}):{" "}
            <Link href={`/verweis/notiz/${encodeURIComponent(duplicate[0].noteId)}`} className="link">
              Notiz öffnen
            </Link>
            {duplicate.length > 1 ? ` (insgesamt ${duplicate.length}-mal)` : ""}.
          </p>
          <p className="mt-2">
            <button type="submit" name="again" value="1" className="btn" disabled={pending}>
              Trotzdem erneut übernehmen
            </button>
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton label="Als Notiz übernehmen" pending={pending} />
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
