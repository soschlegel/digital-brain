"use client";

import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { serverReachable } from "@/components/connection";

import type { RemarkForm } from "./remark-form";

/** Projekt oder Topic zum Verlinken: Beschriftung in der Auswahl und fertiges Markdown. */
export type PlaceLink = { label: string; markdown: string };

export type RemarkEditorProps = {
  taskId: string;
  noteId: string;
  place: { projectId: string; topicId: string | null };
  remark: { id: string; content: string; version: number } | null;
  canEdit: boolean;
  placeLinks: PlaceLink[];
  live: ReactNode;
  children: ReactNode;
};

async function loadForm(): Promise<typeof RemarkForm> {
  // CodeMirror gleich mit anstoßen: sonst zeigte das Formular kurz nur das Ersatz-Textfeld.
  // Scheitert nur das, arbeitet der Editor mit diesem weiter (source-editor.tsx).
  const [form] = await Promise.all([import("./remark-form"), import("@/components/content/editor/codemirror").catch(() => null)]);
  return form.RemarkForm;
}

/**
 * Anmerkung einer Aufgabe: gelesen (`children`, auf dem Server gerendert)
 * oder im Bearbeiten-Modus mit den Bausteinen des Notiz-Editors
 * (Quelltextfeld, Werkzeugleiste, „Verweis einfügen“). Gespeichert wird
 * ausdrücklich, nicht automatisch; veralteter Stand → Meldung, der Text
 * bleibt im Feld.
 *
 * `live` (Live-Aktualisierung der Seite) hängt nur beim Lesen ein: Entfernt
 * jemand gleichzeitig die Aufgabenzeile, wird die Seite beim Neuladen zur
 * 404 — ungespeicherter Text ginge mit ihr verloren. So meldet erst das
 * Speichern, was sich geändert hat.
 *
 * Der Bearbeiten-Modus (remark-form.tsx mit den Editor-Bausteinen und
 * CodeMirror) wird erst geladen, wenn ihn jemand öffnet; bis er da ist, bleibt
 * die Anmerkung stehen, damit nichts springt.
 */
export function RemarkEditor({ canEdit, live, children, ...form }: RemarkEditorProps) {
  const router = useRouter();
  const [Form, setForm] = useState<typeof RemarkForm | null>(null);
  const [state, setState] = useState<"read" | "opening" | "failed" | "edit">("read");
  const editButton = useRef<HTMLButtonElement>(null);

  const open = async () => {
    setState("opening");
    try {
      const Loaded = await loadForm();
      setForm(() => Loaded);
      setState("edit");
    } catch {
      setState("failed");
    }
  };
  const close = (saved: boolean) => {
    setState("read");
    // Während der Bearbeitung ruhte die Live-Aktualisierung; nach dem
    // Speichern hat die Antwort der Action die neue Seite schon gebracht.
    // Ohne Verbindung nicht neu laden; nach dem Wiederverbinden tut es `live`.
    if (!saved) void serverReachable().then((ok) => ok && router.refresh());
    requestAnimationFrame(() => editButton.current?.focus());
  };

  if (state === "edit" && Form && canEdit) return <Form {...form} onClose={close} />;

  // Schon beim Hinzeigen, Antippen oder Ansteuern laden: Der Klick wartet dann kaum noch.
  const preload = () => void loadForm().catch(() => undefined);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {live}
      {children}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            ref={editButton}
            type="button"
            className={form.remark ? "btn" : "btn-primary"}
            onClick={() => void open()}
            onPointerEnter={preload}
            onPointerDown={preload}
            onFocus={preload}
            disabled={state === "opening"}
            aria-busy={state === "opening"}
            data-testid="remark-edit"
          >
            {form.remark ? "Anmerkung bearbeiten" : "Anmerkung hinzufügen"}
          </button>
          {state === "failed" && (
            <span role="alert" className="text-sm text-danger">
              Der Editor konnte nicht geladen werden. Prüfe die Verbindung oder lade die Seite neu.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
