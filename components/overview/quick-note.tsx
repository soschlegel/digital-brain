"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import type { QuickNoteState } from "@/app/(app)/overview-actions";
import { PlacePicker, type PickerProject } from "@/components/places/place-picker";
import { singleUrlIn } from "@/lib/bookmarks/url";

type Kind = "notiz" | "aufgabe";

function Submit({ offerLink, kind }: { offerLink: boolean; kind: Kind }) {
  const { pending } = useFormStatus();
  // Text ist genau eine Adresse → standardmäßig als Link in die Sammlung
  // (Server entscheidet genauso); als Notiz nur auf ausdrücklichen Wunsch.
  if (offerLink) {
    return (
      <>
        <button type="submit" name="as" value="link" className="btn-primary" disabled={pending} data-testid="quick-note-as-link">
          {pending ? "Speichert…" : "Als Link speichern"}
        </button>
        <button type="submit" name="as" value="notiz" className="btn" disabled={pending} data-testid="quick-note-submit">
          Als Notiz anlegen
        </button>
      </>
    );
  }
  return (
    <button type="submit" className="btn-primary" disabled={pending} data-testid="quick-note-submit">
      {pending ? "Speichert…" : kind === "aufgabe" ? "Aufgabe anlegen" : "Notiz anlegen"}
    </button>
  );
}

/** Umschalter „Notiz | Aufgabe“ als Optionsfelder (gehen ohne JavaScript mit dem Formular mit). */
function KindSwitch({ kind, onChange }: { kind: Kind; onChange: (k: Kind) => void }) {
  return (
    <fieldset className="inline-flex w-fit rounded-lg border border-line bg-surface p-0.5" data-testid="quick-kind">
      <legend className="sr-only">Anlegen als</legend>
      {(
        [
          ["notiz", "Notiz"],
          ["aufgabe", "Aufgabe"],
        ] as const
      ).map(([value, label]) => (
        <label
          key={value}
          className="inline-flex min-h-11 cursor-pointer items-center rounded-md px-4 text-sm text-muted has-[:checked]:bg-surface-2 has-[:checked]:font-medium has-[:checked]:text-ink has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-500 sm:min-h-8"
        >
          <input type="radio" name="art" value={value} checked={kind === value} onChange={() => onChange(value)} className="sr-only" data-testid={`quick-kind-${value}`} />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

/**
 * Schnelleingabe auf der Übersicht: Umschalter „Notiz | Aufgabe“, Text
 * (Pflicht), bei Notizen Titel (optional), Ziel (nur Orte mit Schreibrecht;
 * Vorauswahl = zuletzt benutztes Ziel). Art und Ziel merkt sich der Server.
 * Notiz: Strg+Enter speichert. Aufgabe: eine Zeile, Enter speichert; sie
 * landet in der Sammel-Notiz „Aufgaben“ des Ziels.
 */
export function QuickNote({
  action,
  targets,
  places,
  defaultTarget,
  defaultKind = "notiz",
  autoFocus = false,
  collapsible = false,
}: {
  action: (state: QuickNoteState, form: FormData) => Promise<QuickNoteState>;
  /** Ziele für das native `<select>` (ohne JavaScript). */
  targets: Array<{ value: string; label: string }>;
  /** Dieselben Ziele für die Ortswahl (Werte `projektId[:topicId]`). */
  places: PickerProject[];
  defaultTarget: string;
  defaultKind?: Kind;
  autoFocus?: boolean;
  /** Schmal (Handy) nur eine Zeile, die beim Antippen aufklappt; breit immer offen. */
  collapsible?: boolean;
}) {
  const [state, formAction] = useActionState(action, { ok: false });
  const formRef = useRef<HTMLFormElement>(null);
  // Alle Felder gesteuert: React setzt Formulare nach jeder Action zurück —
  // bei einem Fehler soll der Text aber bleiben, und das Ziel immer.
  const [target, setTarget] = useState(defaultTarget);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [kind, setKind] = useState<Kind>(defaultKind);
  const [expanded, setExpanded] = useState(autoFocus);
  // Zugeklappt (nur schmal): Titel, Ziel und Knöpfe ausgeblendet, das Textfeld einzeilig.
  const folded = collapsible && !expanded && content === "";
  const hideWhenFolded = folded ? "max-sm:hidden" : "";
  const selectRef = useRef<HTMLSelectElement>(null);
  // Der Formular-Reset stellt bei <select> die ursprünglich gerenderte
  // Option wieder her, ohne dass React es merkt — Auswahl danach angleichen.
  useEffect(() => {
    if (selectRef.current && selectRef.current.value !== target) selectRef.current.value = target;
  }, [state.seq, target]);
  const [lastSeq, setLastSeq] = useState(state.seq);
  if (state.seq !== lastSeq) {
    // Nach Erfolg leeren (Zustand beim Rendern angleichen statt Effekt).
    setLastSeq(state.seq);
    if (state.ok) {
      setTitle("");
      setContent("");
    }
  }

  return (
    <form
      ref={formRef}
      action={formAction}
      className={`flex flex-col gap-3 ${collapsible ? "max-sm:rounded-xl max-sm:border max-sm:border-line max-sm:bg-surface max-sm:p-3 max-sm:dark:border-transparent" : ""} ${folded ? "max-sm:p-1" : ""}`}
      data-testid="quick-note"
      data-folded={folded ? "1" : "0"}
    >
      <div className={hideWhenFolded}>
        {/* Kein Fokus ins Textfeld beim Umschalten: am Handy spränge sonst die Tastatur auf und verdeckte Ort und Knopf. */}
        <KindSwitch kind={kind} onChange={setKind} />
      </div>
      <div>
        <label htmlFor="quick-note-content" className={`label ${folded ? "max-sm:sr-only" : ""}`}>
          {kind === "aufgabe" ? (
            "Aufgabe"
          ) : (
            <>
              {collapsible ? <span className="sm:hidden">Schnellnotiz: </span> : null}Text
            </>
          )}
        </label>
        {kind === "aufgabe" ? (
          <input
            id="quick-note-content"
            name="content"
            required
            maxLength={500}
            autoComplete="off"
            enterKeyHint="done"
            autoFocus={autoFocus}
            onFocus={() => setExpanded(true)}
            className={`input max-sm:min-h-11 ${folded ? "max-sm:border-transparent max-sm:bg-transparent" : ""}`}
            placeholder="Neue Aufgabe, z. B. Schornsteinfeger anrufen morgen"
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
        ) : (
          <textarea
            id="quick-note-content"
            name="content"
            required
            rows={4}
            autoFocus={autoFocus}
            onFocus={() => setExpanded(true)}
            className={`input ${folded ? "max-sm:!h-11 max-sm:!min-h-11 max-sm:resize-none max-sm:border-transparent max-sm:bg-transparent" : ""}`}
            placeholder="Gedanke, Link, Aufgabe …"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                formRef.current?.requestSubmit();
              }
            }}
          />
        )}
        {kind === "aufgabe" && (
          <p className={`mt-1 text-xs text-muted ${hideWhenFolded}`}>Landet in der Notiz „Aufgaben“ am gewählten Ort. Datum („bis Freitag“) und @Name werden erkannt.</p>
        )}
      </div>
      <div className={`grid gap-3 ${kind === "notiz" ? "sm:grid-cols-2" : ""} ${hideWhenFolded}`}>
        <div className={kind === "aufgabe" ? "hidden" : ""}>
          <label htmlFor="quick-note-title" className="label">
            Titel <span className="font-normal text-muted">(optional)</span>
          </label>
          <input id="quick-note-title" name="title" className="input" maxLength={200} placeholder={singleUrlIn(content) !== null ? "sonst automatisch" : "sonst erste Zeile"} enterKeyHint="done" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <PlacePicker
          id="quick-note-target"
          name="target"
          label="Ablegen in"
          projects={places}
          value={target}
          onChange={setTarget}
          testId="quick-note-target"
          fallback={
            <div>
              <label htmlFor="quick-note-target" className="label">
                Ablegen in
              </label>
              <select ref={selectRef} id="quick-note-target" name="target" className="input" value={target} onChange={(e) => setTarget(e.target.value)} required>
                {targets.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          }
        />
      </div>
      <div className={`flex flex-wrap items-center gap-3 ${hideWhenFolded}`}>
        <Submit kind={kind} offerLink={kind === "notiz" && singleUrlIn(content) !== null} />
        {state.error && (
          <span role="alert" className="text-sm text-danger">
            {state.error}{" "}
            {state.href && (
              <Link href={state.href} className="link">
                Vorhandenen öffnen
              </Link>
            )}
          </span>
        )}
        {state.ok && state.message && (
          <span role="status" className="text-sm text-muted" data-testid="quick-note-done">
            {state.message}{" "}
            {state.href && (
              <Link href={state.href} className="link">
                Öffnen
              </Link>
            )}
          </span>
        )}
      </div>
    </form>
  );
}
