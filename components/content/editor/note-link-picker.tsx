"use client";

import { useEffect, useId, useRef, useState } from "react";

export type NoteLinkHit = { id: string; title: string; href: string; place: string };

/**
 * Kleine Suche „Notiz verlinken“: Titel eingeben, Treffer (nur lesbare
 * Notizen, eigenes Projekt zuerst) auswählen → `onPick`. Esc schließt.
 */
export function NoteLinkPicker({ projectId, excludeId, onPick, onClose }: { projectId: string; excludeId?: string; onPick: (hit: NoteLinkHit) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<NoteLinkHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      const params = new URLSearchParams({ q: query, projectId });
      fetch(`/api/notizen/suche?${params.toString()}`, { signal: ctrl.signal, credentials: "same-origin" })
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as { notes?: NoteLinkHit[]; error?: string };
          if (!res.ok || !data.notes) throw new Error(data.error ?? `Fehler ${res.status}`);
          setHits(data.notes.filter((n) => n.id !== excludeId));
          setError(null);
        })
        .catch((err: unknown) => {
          if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : "Suche fehlgeschlagen.");
        });
    }, 200);
    return () => {
      ctrl.abort();
      clearTimeout(t);
    };
  }, [query, projectId, excludeId]);

  return (
    <div
      role="dialog"
      aria-label="Notiz verlinken"
      className="flex flex-col gap-2 rounded-md border border-line bg-surface p-3 shadow-sm"
      data-testid="note-link-picker"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <label htmlFor={inputId} className="label">
        Notiz suchen (Titel)
      </label>
      <div className="flex gap-2">
        <input ref={input} id={inputId} type="search" className="input" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
        <button type="button" className="btn" onClick={onClose}>
          Abbrechen
        </button>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      {hits && hits.length === 0 && <p className="muted">Keine passende Notiz.</p>}
      {hits && hits.length > 0 && (
        <ul className="max-h-64 divide-y divide-line overflow-auto rounded-md border border-line">
          {hits.map((h) => (
            <li key={h.id}>
              <button type="button" className="block w-full px-3 py-1.5 text-left text-sm hover:bg-bg" onClick={() => onPick(h)}>
                <span className="font-medium">{h.title}</span>
                <span className="ml-2 text-xs text-muted">{h.place}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
