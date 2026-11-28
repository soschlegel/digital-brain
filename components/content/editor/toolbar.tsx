"use client";

import type { ReactNode } from "react";

import type { FormatCommand } from "./format";

type Item = { cmd: FormatCommand; label: string; keys?: string; icon: ReactNode };

const svg = (path: ReactNode) => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    {path}
  </svg>
);

const GROUPS: Item[][] = [
  [
    { cmd: "bold", label: "Fett", keys: "Strg+B", icon: <span className="font-bold">B</span> },
    { cmd: "italic", label: "Kursiv", keys: "Strg+I", icon: <span className="font-serif italic">I</span> },
    { cmd: "strike", label: "Durchgestrichen", icon: <span className="line-through">S</span> },
    { cmd: "code", label: "Inline-Code", keys: "Strg+E", icon: <span className="font-mono text-xs">{"<>"}</span> },
  ],
  [
    { cmd: "h1", label: "Überschrift 1", icon: <span className="text-xs font-bold">H1</span> },
    { cmd: "h2", label: "Überschrift 2", icon: <span className="text-xs font-bold">H2</span> },
    { cmd: "h3", label: "Überschrift 3", icon: <span className="text-xs font-bold">H3</span> },
  ],
  [
    {
      cmd: "bullet",
      label: "Aufzählung",
      icon: svg(
        <>
          <circle cx="3" cy="4" r="0.8" fill="currentColor" />
          <circle cx="3" cy="8" r="0.8" fill="currentColor" />
          <circle cx="3" cy="12" r="0.8" fill="currentColor" />
          <path d="M6 4h8M6 8h8M6 12h8" />
        </>,
      ),
    },
    { cmd: "ordered", label: "Nummerierte Liste", icon: <span className="font-mono text-xs">1.</span> },
    { cmd: "task", label: "Aufgabenliste", icon: svg(<><rect x="2" y="3" width="5" height="5" rx="1" /><path d="M3.2 5.6l1 1 1.6-2M9 5.5h5M2.5 12h11.5" /></>) },
    { cmd: "quote", label: "Zitat", icon: <span className="font-serif text-base leading-none">&ldquo;</span> },
  ],
  [
    { cmd: "link", label: "Link", keys: "Strg+K", icon: svg(<><path d="M6.5 9.5l3-3" /><path d="M7 4.5l1-1a2.5 2.5 0 013.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 014.5 9l1-1" /></>) },
    { cmd: "codeblock", label: "Codeblock", icon: svg(<><path d="M5 5L2 8l3 3M11 5l3 3-3 3" /></>) },
    { cmd: "table", label: "Tabelle", icon: svg(<><rect x="2" y="3" width="12" height="10" rx="1" /><path d="M2 7h12M2 10h12M8 3v10" /></>) },
    { cmd: "hr", label: "Trennlinie", icon: svg(<path d="M2 8h12" />) },
  ],
];

/**
 * Werkzeugleiste des Notiz-Editors. Die Knöpfe nehmen den Fokus nicht weg
 * (mousedown verhindert), damit die Auswahl im Editor erhalten bleibt; per
 * Tastatur sind sie normal erreichbar.
 */
export function EditorToolbar({ onCommand, extra, disabled }: { onCommand: (cmd: FormatCommand) => void; extra?: ReactNode; disabled?: boolean }) {
  return (
    // Schmal: eine Zeile, waagerecht wischbar (statt drei umbrochener Zeilen über dem Text).
    // `relative`: Das versteckte Datei-Feld (sr-only, absolut) bleibt so im Scrollbereich
    // und verbreitert nicht die Seite.
    <div
      role="toolbar"
      aria-label="Formatierung"
      className="relative flex w-full min-w-0 max-w-full flex-nowrap items-center gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] sm:w-auto sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden"
      data-testid="editor-toolbar"
    >
      {GROUPS.map((group, i) => (
        <div key={i} className="flex shrink-0 items-center gap-0.5 border-r border-line pr-1 last:border-r-0">
          {group.map((item) => (
            <button
              key={item.cmd}
              type="button"
              className="inline-flex h-10 min-w-10 items-center justify-center rounded px-1.5 text-sm text-ink hover:bg-bg disabled:opacity-50 sm:h-8 sm:min-w-8"
              aria-label={item.label}
              title={item.keys ? `${item.label} (${item.keys})` : item.label}
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onCommand(item.cmd)}
            >
              {item.icon}
            </button>
          ))}
        </div>
      ))}
      {extra}
    </div>
  );
}
