"use client";

import { useActionState, useRef, useState, useSyncExternalStore } from "react";

import { SubmitButton } from "@/components/action-form";
import type { ActionState } from "@/lib/action";

/** Die Fähigkeit ändert sich nicht, solange die Seite steht. */
function subscribeNothing(): () => void {
  return () => {};
}

function browserCanShare(): boolean {
  return typeof navigator.share === "function";
}

/**
 * Öffentlichen Link anlegen: Gültigkeit (Vorgabe 7 Tage), optional Passwort.
 * Den fertigen Link zeigt das Formular GENAU EINMAL (die App speichert das
 * Token nicht) — mit „Kopieren“ und, wo der Browser es kann (Handy),
 * „Teilen …“ über das System-Teilen-Menü.
 */
export function CreateShareForm({ action, baseUrl }: { action: (s: ActionState, f: FormData) => Promise<ActionState>; baseUrl: string | null }) {
  const [state, formAction] = useActionState(action, { ok: false });
  const [validity, setValidity] = useState("7");
  // „Kopiert“ gilt nur für den Link, bei dem geklickt wurde (Kennung seq).
  const [copiedSeq, setCopiedSeq] = useState<number | undefined>(undefined);
  const copied = copiedSeq !== undefined && copiedSeq === state.seq;
  // Teilen-Menü gibt es nur im Browser (Server und Hydration: ohne Knopf).
  const canShare = useSyncExternalStore(subscribeNothing, browserCanShare, () => false);
  const ref = useRef<HTMLFormElement>(null);

  // Nach jedem Anlegen gilt wieder die Vorgabe 7 Tage — schon beim Rendern
  // nachgeführt, passend zum neu aufgebauten Formular (key).
  const [resetFor, setResetFor] = useState(state.seq);
  if (state.ok && state.seq !== resetFor) {
    setResetFor(state.seq);
    setValidity("7");
  }

  const url = state.ok && state.secret ? `${baseUrl ?? window.location.origin}${state.secret}` : null;
  const [minDate] = useState(() => new Date(Date.now() + 24 * 3600_000).toISOString().slice(0, 10));

  return (
    <div className="flex flex-col gap-4">
      {url && (
        <div className="rounded-md border border-accent-500 bg-accent-50 p-3" role="status" data-testid="share-created">
          <p className="mb-2 text-sm font-medium">{state.message} Die Adresse wird nur jetzt angezeigt — bitte gleich kopieren:</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-surface px-2 py-1 text-sm" data-testid="share-url">
              {url}
            </code>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                await navigator.clipboard.writeText(url);
                setCopiedSeq(state.seq);
              }}
            >
              {copied ? "Kopiert" : "Kopieren"}
            </button>
            {canShare && (
              <button type="button" className="btn" onClick={() => void navigator.share({ url }).catch(() => undefined)}>
                Teilen …
              </button>
            )}
          </div>
          <p className="mt-2 text-xs text-muted">Wer diese Adresse hat, kann den Inhalt lesen. Verloren? Einfach einen neuen Link anlegen und den alten widerrufen.</p>
        </div>
      )}

      {/* Neuer Schlüssel nach jedem Anlegen: Formular frisch (Passwort leer, Vorgabe 7 Tage). */}
      <form key={state.ok ? state.seq : 0} ref={ref} action={formAction} className="flex flex-col gap-3" data-testid="share-create-form">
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
