"use client";

import { useEffect, useId, useRef, useState } from "react";

import { focusSearchOrList, typedCharacter } from "@/components/focus-without-keyboard";
import { REFERENCE_HITS_MAX, REFERENCE_ICON, REFERENCE_LABEL, referenceMarkdown, type ReferenceType } from "@/lib/content/reference-parse";

export type ReferenceHit = { type: ReferenceType; id: string; title: string; place: string; rank: 0 | 1 | 2; href: string; fileKind?: string };

const FILTERS: Array<{ value: ReferenceType | "ALL"; label: string }> = [
  { value: "ALL", label: "Alles" },
  { value: "NOTE", label: "Notizen" },
  { value: "FILE", label: "Dateien" },
  { value: "BOOKMARK", label: "Links" },
  { value: "DIAGRAM", label: "Grafiken" },
];

const RANK_LABEL = ["Hier", "Im Projekt", "Andere Projekte"] as const;

export function referenceIcon(hit: Pick<ReferenceHit, "type" | "fileKind">): string {
  if (hit.type === "FILE" && hit.fileKind === "image") return "🖼️";
  return REFERENCE_ICON[hit.type];
}

/**
 * Dialog „Verweis einfügen“: Suche über Notizen, Dateien, Links und Grafiken
 * (nur lesbare; derselbe Ort zuerst, dann das Projekt, dann andere
 * Projekte), Filter nach Art, Auswahl → `onPick` mit fertigem Markdown.
 * Esc schließt. Ersetzt die frühere reine Notiz-Suche.
 *
 * Fokus beim Öffnen: mit der Maus im Suchfeld, mit dem Finger auf dem
 * Dialog selbst (sonst verdeckt die Bildschirmtastatur Filter und Treffer;
 * `focusSearchOrList`). Tippen auf einer Hardware-Tastatur landet dann
 * trotzdem im Suchfeld.
 */
export function ReferencePicker({
  projectId,
  topicId,
  excludeNoteId,
  onPick,
  onClose,
}: {
  projectId: string;
  topicId: string | null;
  excludeNoteId?: string;
  onPick: (markdown: string, hit: ReferenceHit) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ReferenceType | "ALL">("ALL");
  const [hits, setHits] = useState<ReferenceHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    focusSearchOrList(input.current, dialog.current);
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      const params = new URLSearchParams({ q: query, projectId });
      if (topicId) params.set("topicId", topicId);
      if (excludeNoteId) params.set("noteId", excludeNoteId);
      if (filter !== "ALL") params.append("type", filter);
      fetch(`/api/verweise/suche?${params.toString()}`, { signal: ctrl.signal, credentials: "same-origin" })
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as { items?: ReferenceHit[]; error?: string };
          if (!res.ok || !data.items) throw new Error(data.error ?? `Fehler ${res.status}`);
          setHits(data.items);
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
  }, [query, projectId, topicId, excludeNoteId, filter]);

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-label="Verweis einfügen"
      // Nur per Skript fokussierbar (Öffnen mit dem Finger).
      tabIndex={-1}
      className="flex flex-col gap-2 rounded-md border border-line bg-surface p-3 shadow-sm outline-none"
      data-testid="reference-picker"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
          return;
        }
        // Fokus auf dem Dialog selbst und getippt: ab ins Suchfeld.
        const typed = e.target === e.currentTarget ? typedCharacter(e) : null;
        if (typed) {
          e.preventDefault();
          setQuery((q) => q + typed);
          input.current?.focus();
        }
      }}
    >
      <label htmlFor={inputId} className="label">
        Notiz, Datei, Link oder Grafik suchen
      </label>
      <div className="flex gap-2">
        <input
          ref={input}
          id={inputId}
          type="search"
          className="input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
          placeholder="Titel oder Dateiname"
        />
        <button type="button" className="btn" onClick={onClose}>
          Abbrechen
        </button>
      </div>
      <div role="group" aria-label="Art" className="flex flex-wrap gap-1">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={filter === f.value}
            className={`min-h-9 rounded-full border px-3 text-sm ${filter === f.value ? "border-accent-600 bg-accent-600 text-white" : "border-line hover:bg-bg"}`}
            onClick={() => setFilter(f.value)}
          >
            {f.label}
          </button>
        ))}
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      {hits && hits.length === 0 && <p className="muted">Nichts Passendes gefunden.</p>}
      {hits && hits.length > 0 && (
        <ul className="max-h-72 divide-y divide-line overflow-auto rounded-md border border-line" data-testid="reference-hits">
          {hits.map((h, i) => (
            <li key={`${h.type}:${h.id}`}>
              {(i === 0 || hits[i - 1].rank !== h.rank) && (
                <p className="bg-bg px-3 py-1 text-xs font-medium text-muted" aria-hidden>
                  {RANK_LABEL[h.rank]}
                </p>
              )}
              <button
                type="button"
                className="flex min-h-11 w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-bg"
                data-testid="reference-hit"
                data-type={h.type}
                onClick={() => onPick(referenceMarkdown(h), h)}
              >
                <span aria-hidden>{referenceIcon(h)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{h.title}</span>
                  <span className="block truncate text-xs text-muted">
                    {REFERENCE_LABEL[h.type]} · {h.place}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {hits && hits.length >= REFERENCE_HITS_MAX && (
        <p className="text-xs text-muted" data-testid="reference-limited">
          Gezeigt werden höchstens {REFERENCE_HITS_MAX} Treffer. Fehlt etwas, tipp mehr vom Titel ein.
        </p>
      )}
    </div>
  );
}
