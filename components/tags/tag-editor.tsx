"use client";

/**
 * Stichworte einer Notiz, eines Links oder einer Datei mit Schreibrecht:
 * Etiketten (Link zur Stichwort-Seite) mit „×“ zum Entfernen und
 * „+ Stichwort“. Die Auswahl zeigt sofort die häufigsten sichtbaren
 * Stichworte zum Antippen; das Eingabefeld bekommt nur mit Maus den Fokus —
 * am Handy käme sonst ungefragt die Tastatur und verdeckte die Vorschläge
 * (components/focus-without-keyboard.ts). Rechte prüft der Server.
 */
import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition } from "react";

import { addTagAction, removeTagAction } from "@/app/(app)/stichworte/actions";
import { focusSearchOrList, typedCharacter } from "@/components/focus-without-keyboard";
import { useLeaveGuard } from "@/components/leave-guard";
import { CloseIcon } from "@/components/shell/icons";
import { TAG_NAME_MAX, tagHref, tagKey } from "@/lib/tags/normalize";

import { TAG_CHIP_CLASS } from "./tag-chips";

type Tag = { key: string; name: string; fromText: boolean };
type Suggestion = { key: string; name: string; count: number };

export function TagEditor({ type, id, initial, canEdit }: { type: "NOTE" | "BOOKMARK" | "FILE"; id: string; initial: Tag[]; canEdit: boolean }) {
  const [tags, setTags] = useState<Tag[]>(initial);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useLeaveGuard(pending);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const inputId = useId();

  // Neuer Stand vom Server (anderes Gerät, Speichern mit #wort): beim Rendern übernehmen.
  const initialKey = initial.map((t) => `${t.key}:${t.fromText}`).join("|");
  const [seenKey, setSeenKey] = useState(initialKey);
  if (seenKey !== initialKey) {
    setSeenKey(initialKey);
    setTags(initial);
  }

  // Vorschläge: ohne Eingabe die häufigsten, sonst passende (entprellt).
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    const timer = setTimeout(
      () => {
        fetch(`/api/stichworte?q=${encodeURIComponent(value.trim())}`, { signal: ctrl.signal })
          .then((r) => (r.ok ? r.json() : { items: [] }))
          .then((d: { items?: Suggestion[] }) => setSuggestions(d.items ?? []))
          .catch(() => undefined);
      },
      value ? 150 : 0,
    );
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, value]);

  useEffect(() => {
    if (open) focusSearchOrList(input.current, panel.current);
  }, [open]);

  if (!canEdit && tags.length === 0) return null;

  const have = new Set(tags.map((t) => t.key));
  const shown = suggestions.filter((s) => !have.has(s.key)).slice(0, 8);
  const typedKey = tagKey(value);

  function close() {
    setOpen(false);
    setValue("");
    setError(null);
    opener.current?.focus({ preventScroll: true });
  }

  function add(name: string) {
    if (!name.trim()) return;
    setError(null);
    startTransition(async () => {
      const res = await addTagAction(type, id, name);
      if (res.ok) {
        setTags(res.tags);
        setValue("");
      } else setError(res.error);
    });
  }

  function remove(t: Tag) {
    setError(null);
    startTransition(async () => {
      const res = await removeTagAction(type, id, t.key);
      if (res.ok) setTags(res.tags);
      else setError(res.error);
    });
  }

  return (
    <div className="flex flex-col gap-2" data-testid="tag-editor">
      <ul className="flex flex-wrap items-center gap-1.5" aria-label="Stichworte">
        {tags.map((t) => (
          <li key={t.key} className={`${TAG_CHIP_CLASS} min-w-0 text-sm`} data-testid="tag-chip-item">
            <Link
              href={tagHref(t.key)}
              className="min-w-0 truncate py-1 pl-2.5 pr-2.5 [overflow-wrap:anywhere] data-[edit]:pr-1"
              data-edit={canEdit ? "" : undefined}
              title={t.fromText ? `Aus „#${t.name}“ bzw. „Stichworte:“ im Text` : undefined}
              data-testid="tag-chip"
            >
              {t.name}
            </Link>
            {canEdit && (
              <button
                type="button"
                className="-my-1 inline-flex min-h-8 min-w-8 items-center justify-center rounded-full text-muted hover:text-ink disabled:opacity-50"
                aria-label={`Stichwort „${t.name}“ entfernen`}
                title={t.fromText ? "Entfernen — steht es noch als #wort im Text, kommt es beim nächsten Speichern wieder." : "Entfernen"}
                onClick={() => remove(t)}
                disabled={pending}
                data-testid="tag-remove"
              >
                <CloseIcon size={14} />
              </button>
            )}
          </li>
        ))}
        {canEdit && !open && (
          <li>
            <button
              ref={opener}
              type="button"
              className="inline-flex min-h-8 items-center rounded-full px-2.5 text-sm text-muted border border-dashed border-line hover:border-accent-500 hover:text-ink"
              onClick={() => setOpen(true)}
              aria-expanded={false}
              data-testid="tag-add-open"
            >
              + Stichwort
            </button>
          </li>
        )}
      </ul>
      {open && (
        <div
          ref={panel}
          tabIndex={-1}
          role="group"
          aria-label="Stichwort hinzufügen"
          className="flex max-w-xl flex-col gap-2 rounded-lg border border-line bg-surface p-2 outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              close();
              return;
            }
            // Tippen auf einer Hardware-Tastatur, während die Auswahl den Fokus hat: ab ins Feld.
            const ch = e.target === panel.current ? typedCharacter(e) : null;
            if (ch) {
              e.preventDefault();
              setValue((v) => v + ch);
              input.current?.focus();
            }
          }}
          data-testid="tag-add-panel"
        >
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              add(value);
            }}
          >
            <label htmlFor={inputId} className="sr-only">
              Stichwort
            </label>
            <input
              ref={input}
              id={inputId}
              className="input min-w-0 flex-1"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Neues Stichwort"
              maxLength={TAG_NAME_MAX + 5}
              autoComplete="off"
              autoCapitalize="sentences"
              enterKeyHint="done"
              data-testid="tag-add-input"
            />
            <button type="submit" className="btn-primary" disabled={pending || !typedKey}>
              Hinzufügen
            </button>
            <button type="button" className="btn" onClick={close}>
              Fertig
            </button>
          </form>
          {shown.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Vorschläge" data-testid="tag-suggestions">
              {shown.map((s) => (
                <li key={s.key}>
                  <button
                    type="button"
                    className="inline-flex min-h-8 items-center gap-1 rounded-full bg-surface-2 px-2.5 text-sm ring-1 ring-line hover:ring-accent-500 disabled:opacity-50"
                    onClick={() => add(s.name)}
                    disabled={pending}
                    data-testid="tag-suggestion"
                  >
                    {s.name}
                    <span className="text-xs text-muted">{s.count}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {shown.length === 0 && !value && <p className="text-xs text-muted">Noch keine Stichworte — gib oben das erste ein.</p>}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger" data-testid="tag-error">
          {error}
        </p>
      )}
    </div>
  );
}
