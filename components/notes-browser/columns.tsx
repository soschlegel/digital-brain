"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * Spalten der Notizen-Ansicht. Welche Spalte sichtbar ist, folgt aus der
 * Adresse (`level`), nicht aus Client-Zustand:
 *  - schmal (< md): nur die tiefste Ebene — Baum, Liste oder Notiz,
 *  - mittel (md bis xl): Liste und Notiz; der Baum ist einklappbar (nur
 *    dieser Knopf ist Client-Zustand) und steht offen, solange keine Notiz
 *    gewählt ist,
 *  - breit (ab xl): alle drei.
 * Ohne JavaScript bleibt die Seite bedienbar (alles sind Links); nur der
 * Knopf zum Aufklappen des Baums wirkt dann nicht.
 */
export function NotesColumns({
  level,
  tree,
  list,
  listKey,
  note,
}: {
  level: "tree" | "list" | "note";
  tree: ReactNode;
  list: ReactNode;
  /** Kennung der gezeigten Liste (Ort, Sortierung, Seite): Wechselt sie, beginnt die Spalte wieder oben. */
  listKey: string;
  /** null = keine Notiz gewählt (breit: Hinweis). */
  note: ReactNode | null;
}) {
  const [treeOpen, setTreeOpen] = useState(false);
  const hasNote = note !== null;
  // Kein `key` an der Spalte: Der würde den Auswahlmodus der Liste beim Blättern beenden (in den anderen Listen bleibt er an).
  const listColumn = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    listColumn.current?.scrollTo(0, 0);
  }, [listKey]);
  const sticky = "md:sticky md:top-4 md:max-h-[calc(100dvh-2rem)] md:self-start md:overflow-y-auto";
  // Die Spalte beginnt unter dem Seitenkopf und reicht ungescrollt unter den Fensterrand. Im Auswahlmodus kürzer,
  // damit die an ihrem Ende klebende Leiste mit den Aktionen immer ganz zu sehen ist.
  const selecting = "md:has-[[data-testid=bulk-bar]]:max-h-[calc(100dvh-9rem)]";
  return (
    <div className="flex flex-col gap-3">
      {hasNote && (
        <button
          type="button"
          aria-expanded={treeOpen}
          aria-controls="notes-tree"
          onClick={() => setTreeOpen((o) => !o)}
          className="btn hidden self-start md:max-xl:inline-flex"
          data-testid="notes-tree-toggle"
        >
          {treeOpen ? "Projekte und Topics ausblenden" : "Projekte und Topics zeigen"}
        </button>
      )}
      <div className="flex min-w-0 gap-5">
        <nav
          id="notes-tree"
          aria-label="Projekte und Topics"
          className={`w-full md:w-56 md:shrink-0 xl:w-60 ${sticky} ${level === "tree" ? "" : "max-md:hidden"} ${hasNote && !treeOpen ? "md:max-xl:hidden" : ""}`}
          data-testid="notes-column-tree"
        >
          {tree}
        </nav>
        {/* Eigene Scrollleiste: Ohne Zurücksetzen (oben) bliebe sie nach dem Blättern am Ende der Liste stehen. */}
        <div
          ref={listColumn}
          className={`w-full min-w-0 ${sticky} ${selecting} ${level === "list" ? "" : "max-md:hidden"} ${hasNote ? "md:w-64 md:shrink-0 lg:w-80" : "md:flex-1 xl:w-80 xl:flex-none"}`}
          data-testid="notes-column-list"
        >
          {list}
        </div>
        <div className={`w-full min-w-0 flex-1 ${level === "note" ? "" : "max-md:hidden"} ${hasNote ? "" : "md:max-xl:hidden"}`} data-testid="notes-column-note">
          {note ?? (
            <p className="muted rounded-xl border border-dashed border-line px-4 py-10 text-center text-sm" data-testid="notes-note-empty">
              Wähle eine Notiz aus der Liste.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
