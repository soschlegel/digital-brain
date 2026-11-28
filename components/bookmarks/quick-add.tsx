"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";

import type { BookmarkFormState } from "@/app/(app)/projekte/bookmark-actions";

function Submit({ label, name, value, primary = true }: { label: string; name?: string; value?: string; primary?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name={name} value={value} className={primary ? "btn-primary" : "btn"} disabled={pending}>
      {pending && primary ? "Speichert…" : label}
    </button>
  );
}

/**
 * Schnelles Anlegen über der Linkliste: Adresse einfügen genügt, Titel und
 * Beschreibung optional (aufklappbar). Ist die Adresse am Ort schon
 * gespeichert, bietet das Formular den vorhandenen Link an oder legt ihn auf
 * Wunsch trotzdem an. Nach Erfolg sind die Felder wieder leer.
 */
export function BookmarkQuickAdd({ action }: { action: (state: BookmarkFormState, form: FormData) => Promise<BookmarkFormState> }) {
  const [state, formAction] = useActionState(action, { ok: false });
  // Gesteuert: React setzt Formulare nach jeder Action zurück — bei einem
  // Fehler (z. B. doppelte Adresse) sollen die Eingaben aber bleiben.
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [lastSeq, setLastSeq] = useState(state.seq);
  if (state.seq !== lastSeq) {
    setLastSeq(state.seq);
    if (state.ok) {
      setUrl("");
      setTitle("");
      setDescription("");
    }
  }

  return (
    <form action={formAction} className="card flex flex-col gap-3" data-testid="bookmark-quick-add">
      <div>
        <label htmlFor="bookmark-url" className="label">
          Adresse
        </label>
        <input
          id="bookmark-url"
          name="url"
          type="text"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          required
          maxLength={2048}
          className="input"
          placeholder="https://… einfügen"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </div>
      <details className="group" open={Boolean(title || description) || undefined}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm text-accent-700 [&::-webkit-details-marker]:hidden sm:min-h-0">
          Titel und Beschreibung <span className="ml-1 font-normal text-muted">(optional)</span>
        </summary>
        <div className="mt-2 grid gap-3">
          <div>
            <label htmlFor="bookmark-title" className="label">
              Titel <span className="font-normal text-muted">(sonst aus der Adresse)</span>
            </label>
            <input id="bookmark-title" name="title" className="input" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} enterKeyHint="done" />
          </div>
          <div>
            <label htmlFor="bookmark-description" className="label">
              Beschreibung
            </label>
            <textarea id="bookmark-description" name="description" rows={2} maxLength={2000} className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
      </details>
      <div className="flex flex-wrap items-center gap-3">
        <Submit label="Link speichern" />
        {state.error && !state.duplicate && (
          <span role="alert" className="text-sm text-danger">
            {state.error}
          </span>
        )}
        {state.ok && state.message && (
          <span role="status" className="text-sm text-muted" data-testid="bookmark-saved">
            {state.message}
          </span>
        )}
      </div>
      {state.duplicate && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-line bg-bg p-3 text-sm" data-testid="bookmark-duplicate">
          <span>Diese Adresse ist hier schon gespeichert.</span>
          <Link href={state.duplicate.href} className="link inline-flex min-h-11 items-center sm:min-h-0">
            „{state.duplicate.title}“ öffnen
          </Link>
          <Submit label="Trotzdem anlegen" name="allowDuplicate" value="1" primary={false} />
        </div>
      )}
    </form>
  );
}
