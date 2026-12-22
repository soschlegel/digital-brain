"use client";

import Link from "next/link";
import { useActionState, useCallback, useRef, useState } from "react";

import { SubmitButton } from "@/components/action-form";
import type { ActionState } from "@/lib/action";

import { useCreatedShare } from "./created-share";
import { ShareAddress } from "./share-address";

/**
 * Öffentlichen Link anlegen: Gültigkeit (Vorgabe 7 Tage), optional Passwort.
 * Den fertigen Link zeigt das Formular hervorgehoben mit `ShareAddress`
 * (Kopieren, Teilen, QR-Code) und klappt sich danach ein — „Weiteren Link
 * anlegen“ öffnet es wieder. Später findet der Ersteller den Link unter
 * „Freigaben“ wieder.
 */
export function CreateShareForm({ action, baseUrl, title }: { action: (s: ActionState, f: FormData) => Promise<ActionState>; baseUrl: string | null; title?: string }) {
  // Die Liste „Aktive Links“ darunter soll dieselbe Adresse nicht noch einmal
  // zeigen — auch nicht für einen Augenblick. Deshalb erfährt sie die neue
  // Adresse schon, bevor die Antwort samt neuer Liste dargestellt wird: Die
  // Meldung hier läuft als gewöhnliche Aktualisierung vor dem Übergang, der
  // das Ergebnis und die frische Liste zeigt. (Ein Effekt nach dem Rendern
  // kam zu spät; die Liste zeigte die volle Adresse kurz an.)
  const announce = useCreatedShare().set;
  const run = useCallback(
    async (prev: ActionState, data: FormData) => {
      const res = await action(prev, data);
      if (res.ok && res.secret) announce(res.secret);
      return res;
    },
    [action, announce],
  );
  const [state, formAction] = useActionState(run, { ok: false });
  const [validity, setValidity] = useState("7");
  const ref = useRef<HTMLFormElement>(null);

  // Nach jedem Anlegen gilt wieder die Vorgabe 7 Tage — schon beim Rendern
  // nachgeführt, passend zum neu aufgebauten Formular (key).
  const [resetFor, setResetFor] = useState(state.seq);
  // Nach dem Anlegen eingeklappt: Die Seite zeigt dann nur die neue Adresse.
  const [formOpen, setFormOpen] = useState(true);
  if (state.ok && state.seq !== resetFor) {
    setResetFor(state.seq);
    setValidity("7");
    setFormOpen(false);
  }

  const path = state.ok && state.secret ? state.secret : null;
  const [minDate] = useState(() => new Date(Date.now() + 24 * 3600_000).toISOString().slice(0, 10));

  return (
    <div className="flex flex-col gap-4">
      {path && (
        <div className="rounded-md border border-accent-500 bg-accent-50 p-3" role="status" data-testid="share-created">
          <p className="mb-2 text-sm font-medium">{state.message} Die Adresse:</p>
          {/* Neuer Schlüssel je Link: „Kopiert“ und der offene QR-Code gehören zum alten. */}
          <ShareAddress key={state.seq} path={path} baseUrl={baseUrl} title={title} primary />
          <p className="mt-2 text-xs text-muted">
            Wer diese Adresse hat, kann den Inhalt lesen. Du findest sie später unter{" "}
            <Link href="/freigaben" className="link">
              Freigaben
            </Link>{" "}
            wieder, solange der Link gilt.
          </p>
        </div>
      )}

      {!formOpen && (
        <button type="button" className="btn w-fit" onClick={() => setFormOpen(true)} data-testid="share-create-another">
          Weiteren Link anlegen
        </button>
      )}

      {/* Neuer Schlüssel nach jedem Anlegen: Formular frisch (Passwort leer, Vorgabe 7 Tage). */}
      <form key={state.ok ? state.seq : 0} ref={ref} action={formAction} className={`${formOpen ? "flex" : "hidden"} flex-col gap-3`} data-testid="share-create-form">
        <div>
          <label className="label" htmlFor="share-validity">
            Gültig
          </label>
          <select id="share-validity" name="validity" className="input" value={validity} onChange={(e) => setValidity(e.target.value)}>
            <option value="1">1 Tag</option>
            <option value="7">7 Tage</option>
            <option value="30">30 Tage</option>
            <option value="date">Bis zu einem Datum …</option>
            <option value="never">Unbegrenzt</option>
          </select>
        </div>
        {validity === "date" && (
          <div>
            <label className="label" htmlFor="share-date">
              Gültig bis einschließlich
            </label>
            <input id="share-date" name="date" type="date" className="input" min={minDate} required />
          </div>
        )}
        {validity === "never" && (
          <p className="text-sm text-muted" data-testid="share-never-hint">
            Unbegrenzt heißt: Der Link gilt, bis du ihn widerrufst. Besser eine Frist wählen, wenn du nicht sicher bist.
          </p>
        )}
        <div>
          <label className="label" htmlFor="share-password-new">
            Passwort <span className="font-normal text-muted">(optional, mindestens 8 Zeichen)</span>
          </label>
          <input id="share-password-new" name="password" type="password" className="input" minLength={8} maxLength={200} autoComplete="new-password" />
          <p className="mt-1 text-xs text-muted">Das Passwort wird nach dem Anlegen nie wieder angezeigt. Gib es auf einem anderen Weg weiter als den Link.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton label="Link anlegen" />
          {state.error && (
            <span role="alert" className="text-sm text-danger">
              {state.error}
            </span>
          )}
        </div>
      </form>
    </div>
  );
}
