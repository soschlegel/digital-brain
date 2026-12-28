"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import type { ActionState } from "@/lib/action";
import type { QuickNoteState } from "@/app/(app)/overview-actions";
import { actionFailure, MAYBE_ADDED } from "@/components/connection";
import { PlacePicker, type PickerProject } from "@/components/places/place-picker";
import { ownFormAction } from "@/components/realtime/own-form-action";
import { PublicTopicNotice } from "@/components/shares/public-topic-notice";
import { DueHint } from "@/components/tasks/due-hint";
import { showToast } from "@/components/ui/toast";
import { singleUrlIn } from "@/lib/bookmarks/url";
import { findPlace } from "@/lib/places/picker";

import { DictationControl, useDictation } from "./dictation";
import { SimilarHint } from "./similar-hint";

type Kind = "notiz" | "aufgabe";

function Submit({ offerLink, kind, inbox }: { offerLink: boolean; kind: Kind; inbox: boolean }) {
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
      {pending ? "Speichert…" : kind === "aufgabe" ? "Aufgabe anlegen" : inbox ? "Sichern" : "Notiz anlegen"}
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
  inbox = null,
  undo = null,
  highlightDictation = false,
  similar = true,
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
  /**
   * Fester Eingang (Schnelleingang): kein Titel, keine Ortswahl — die Zeile
   * „Landet in: … · ändern“ erlaubt ausnahmsweise einen anderen Ort. Dazu
   * „Wofür?“ und die Meldung „Gesichert in … · Öffnen · Rückgängig“.
   */
  inbox?: { value: string; label: string; projectId: string; topicId: string | null } | null;
  /** „Rückgängig“ in der Meldung nach dem Sichern (nur mit Eingang). */
  undo?: ((encoded: string) => Promise<ActionState>) | null;
  /**
   * Verknüpfung „Diktieren“ der App: Knopf „Diktieren“ hervorheben (der
   * Browser startet die Erkennung erst nach einem Tipp, nicht beim Öffnen).
   */
  highlightDictation?: boolean;
  /** Hinweis „Ähnlich: …“ nach dem Sichern (Standard an; persönlich abschaltbar). */
  similar?: boolean;
}) {
  const [state, formAction] = useActionState(ownFormAction(action, MAYBE_ADDED), { ok: false });
  const formRef = useRef<HTMLFormElement>(null);
  const contentRef = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const router = useRouter();
  // Alle Felder gesteuert: React setzt Formulare nach jeder Action zurück —
  // bei einem Fehler soll der Text aber bleiben, und das Ziel immer.
  const [target, setTarget] = useState(inbox?.value ?? defaultTarget);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [wofuer, setWofuer] = useState("");
  const [kind, setKind] = useState<Kind>(defaultKind);
  const [expanded, setExpanded] = useState(autoFocus || highlightDictation);
  // Mit Eingang: Ortswahl nur auf Wunsch („ändern“).
  const [choosing, setChoosing] = useState(false);
  const inboxMode = inbox !== null;
  const atInbox = inboxMode && target === inbox.value;
  // Live-Diktat (Web Speech API): Text läuft ins Feld, gesichert wird nur mit dem Knopf.
  const getField = useCallback(() => contentRef.current, []);
  const expand = useCallback(() => setExpanded(true), []);
  const dictation = useDictation({ getField, value: content, setValue: setContent, maxLength: kind === "aufgabe" ? 500 : null, onStart: expand });
  const stopDictation = dictation.stop;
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
      setWofuer("");
    }
  }

  const undoAction = undo;
  const toastSaved = useCallback(
    (res: { placeLabel?: string; href?: string; undo?: string }, what = "Gesichert", after = "") => {
      showToast({
        message: `${res.placeLabel ? `${what} in „${res.placeLabel}“` : what}${after}`,
        link: res.href ? { label: "Öffnen", href: res.href } : undefined,
        action:
          res.undo && undoAction
            ? {
                label: "Rückgängig",
                run: async () => {
                  let r: ActionState;
                  try {
                    r = await undoAction(res.undo!);
                  } catch (err) {
                    // Kein Neuladen ohne Verbindung (components/connection.ts).
                    showToast({ message: actionFailure(err, { result: "nicht rückgängig gemacht", retry: "" }).trimEnd() });
                    return;
                  }
                  showToast({ message: r.ok ? "Rückgängig gemacht." : (r.error ?? "Rückgängig ging nicht.") });
                  router.refresh();
                },
              }
            : undefined,
        durationMs: 8000,
      });
    },
    [undoAction, router],
  );

  // Mit Eingang: Rückmeldung als Meldung unten („Gesichert in … · Öffnen · Rückgängig“),
  // das Feld ist danach leer. Am Rechner gleich wieder bereit für den nächsten Gedanken;
  // mit dem Finger kein neuer Fokus, sonst spränge die Tastatur über die Meldung.
  const shownSeq = useRef(state.seq);
  useEffect(() => {
    if (!inboxMode || !state.ok || state.seq === shownSeq.current) return;
    shownSeq.current = state.seq;
    toastSaved(state);
    if (window.matchMedia("(pointer: fine)").matches) contentRef.current?.focus();
  }, [inboxMode, state, toastSaved]);

  return (
    <form
      ref={formRef}
      action={formAction}
      className={`flex flex-col gap-3 ${collapsible ? "max-sm:rounded-xl max-sm:border max-sm:border-line max-sm:bg-surface max-sm:p-3 max-sm:dark:border-transparent" : ""} ${folded ? "max-sm:p-1" : ""}`}
      // Sichern beendet ein laufendes Diktat; gesichert wird, was im Feld steht.
      onSubmit={stopDictation}
      data-testid="quick-note"
      data-folded={folded ? "1" : "0"}
    >
      <div className={hideWhenFolded}>
        {/* Kein Fokus ins Textfeld beim Umschalten: am Handy spränge sonst die Tastatur auf und verdeckte Ort und Knopf. */}
        <KindSwitch
          kind={kind}
          onChange={(k) => {
            stopDictation();
            setKind(k);
          }}
        />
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
        <div className="flex flex-wrap items-start gap-2">
          {kind === "aufgabe" ? (
            <input
              ref={contentRef}
              id="quick-note-content"
              name="content"
              required
              maxLength={500}
              autoComplete="off"
              enterKeyHint="done"
              autoFocus={autoFocus && !highlightDictation}
              onFocus={() => setExpanded(true)}
              className={`input min-w-0 flex-1 max-sm:min-h-11 ${folded ? "max-sm:border-transparent max-sm:bg-transparent" : ""}`}
              placeholder="Neue Aufgabe, z. B. Schornsteinfeger anrufen @morgen"
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                dictation.userEdited(e.target.value, e.target.selectionEnd ?? e.target.value.length);
              }}
            />
          ) : (
            <textarea
              ref={contentRef}
              id="quick-note-content"
              name="content"
              required
              rows={inboxMode ? 3 : 4}
              // Verknüpfung „Diktieren“: kein Fokus, sonst spränge die Tastatur über den Knopf.
              autoFocus={autoFocus && !highlightDictation}
              onFocus={() => setExpanded(true)}
              className={`input min-w-0 flex-1 basis-48 ${folded ? "max-sm:!h-11 max-sm:!min-h-11 max-sm:resize-none max-sm:border-transparent max-sm:bg-transparent" : ""}`}
              placeholder="Gedanke, Link, Aufgabe …"
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                dictation.userEdited(e.target.value, e.target.selectionEnd ?? e.target.value.length);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  formRef.current?.requestSubmit();
                }
              }}
            />
          )}
          {/* Diktieren: wo der Browser Spracherkennung anbietet, in beiden Arten, mit und ohne Eingang, auch zugeklappt. */}
          <DictationControl d={dictation} highlight={highlightDictation} />
        </div>
        {kind === "aufgabe" && (
          <DueHint
            text={content}
            onMark={(v) => {
              setContent(v);
              dictation.userEdited(v, v.length);
            }}
            className={hideWhenFolded}
          />
        )}
        {kind === "aufgabe" && (
          <p className={`mt-1 text-xs text-muted ${hideWhenFolded}`}>Landet in der Notiz „Aufgaben“ am gewählten Ort. Ein Datum mit @ („bis @Freitag“) wird zur Fälligkeit, @Name macht jemanden zuständig.</p>
        )}
      </div>
      {inboxMode && kind === "notiz" && (
        // Beschriftung als Vorsatz im Feld: bleibt sichtbar, wenn etwas eingetragen
        // ist (ein Platzhalter verschwände), und kostet am Handy keine eigene Zeile.
        <div className={`relative ${hideWhenFolded}`}>
          <label htmlFor="quick-note-wofuer" className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-base text-muted sm:text-sm">
            Wofür?<span className="sr-only"> (optional)</span>
          </label>
          <input
            id="quick-note-wofuer"
            name="wofuer"
            className="input !pl-[4.25rem] sm:!pl-16"
            maxLength={200}
            autoComplete="off"
            enterKeyHint="done"
            placeholder="optional, z. B. Geschenkidee"
            value={wofuer}
            onChange={(e) => setWofuer(e.target.value)}
            data-testid="quick-note-wofuer"
          />
        </div>
      )}
      {inboxMode && !choosing ? (
        <input type="hidden" name="target" value={target} />
      ) : (
        // grid-cols-1 (minmax(0,1fr)): Ohne feste Spalte richtet sich die Breite nach dem
        // längsten Inhalt — ein langer Projektname in der Ortswahl machte am Handy die ganze Seite breiter.
        <div className={`grid grid-cols-1 gap-3 ${kind === "notiz" && !inboxMode ? "sm:grid-cols-2" : ""} ${hideWhenFolded}`}>
          {!inboxMode && (
            <div className={kind === "aufgabe" ? "hidden" : ""}>
              <label htmlFor="quick-note-title" className="label">
                Titel <span className="font-normal text-muted">(optional)</span>
              </label>
              <input id="quick-note-title" name="title" className="input" maxLength={200} placeholder={singleUrlIn(content) !== null ? "sonst automatisch" : "sonst erste Zeile"} enterKeyHint="done" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
          )}
          <PlacePicker
            id="quick-note-target"
            name="target"
            label="Ablegen in"
            projects={places}
            value={target}
            onChange={setTarget}
            testId="quick-note-target"
            publicNotice="none"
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
      )}
      {/* Auch mit festem Eingang, wo keine Ortswahl steht. */}
      {findPlace(places, target)?.topic?.shared && <PublicTopicNotice className={hideWhenFolded} />}
      <div className={`flex flex-wrap items-center gap-3 ${hideWhenFolded}`}>
        <Submit kind={kind} inbox={inboxMode} offerLink={kind === "notiz" && singleUrlIn(content) !== null} />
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
        {/* Mit Eingang meldet sich das Sichern unten als Meldung mit „Öffnen“ und „Rückgängig“. */}
        {!inboxMode && state.ok && state.message && (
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
      {/* Nach dem Sichern, sobald der neue Eintrag durchsuchbar ist: „Ähnlich: … (+2)“ — gegen Doppeltes. */}
      {/* Persönlich abschaltbar (Einstellungen → Darstellung, „Ähnliches anzeigen“). */}
      {similar && <SimilarHint target={state.ok && state.created ? { ...state.created, href: state.href } : null} />}
      {inboxMode && inbox && (
        <p className={`-mt-1 text-xs text-muted ${hideWhenFolded}`} data-testid="quick-note-inbox">
          {atInbox ? (
            <>
              Landet in: <span className="font-medium text-ink">{inbox.label}</span>
            </>
          ) : (
            <>Landet ausnahmsweise am gewählten Ort.</>
          )}{" "}
          ·{" "}
          {choosing ? (
            <button
              type="button"
              className="link inline-flex min-h-11 items-center sm:min-h-0"
              onClick={() => {
                setTarget(inbox.value);
                setChoosing(false);
              }}
              data-testid="quick-note-inbox-back"
            >
              zurück zum Eingang
            </button>
          ) : (
            <button type="button" className="link inline-flex min-h-11 items-center sm:min-h-0" onClick={() => setChoosing(true)} data-testid="quick-note-inbox-change">
              ändern
            </button>
          )}
        </p>
      )}
    </form>
  );
}
