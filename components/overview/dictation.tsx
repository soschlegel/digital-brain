"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { HelpLink } from "@/components/HelpLink";
import {
  dictationMessage,
  dictationPending,
  dictationProblem,
  dictationReducer,
  MAX_SILENT_SESSIONS,
  speechLang,
  startDictation,
  type DictationModel,
  type DictationProblem,
  type SpeechResultSnapshot,
} from "@/lib/capture/dictation";

/*
 * Live-Diktat der Schnelleingabe (docs/komponenten/schnelleingang.md#diktieren)
 * über die Web Speech API des Browsers. Die Sprache verarbeitet der
 * Erkennungsdienst des Browsers (bei Chrome: Google), nicht dieser Server;
 * die App bekommt nur Text und speichert keine Aufnahme. Gesichert wird
 * ausschließlich mit „Sichern“ bzw. „Notiz anlegen“.
 */

// Eigene, schmale Typen: SpeechRecognition steht nicht in jeder DOM-Typbibliothek,
// und Chrome kennt sie nur mit Präfix (webkitSpeechRecognition).
type RecognitionResultList = ArrayLike<ArrayLike<{ transcript: string; confidence: number }> & { isFinal: boolean }>;
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((e: { resultIndex: number; results: RecognitionResultList }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type RecognitionCtor = new () => Recognition;

const noop = () => () => {};

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function snapshot(list: RecognitionResultList): SpeechResultSnapshot[] {
  const out: SpeechResultSnapshot[] = [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    const alt = r[0];
    out.push({ transcript: alt?.transcript ?? "", isFinal: r.isFinal, confidence: alt?.confidence });
  }
  return out;
}

export type DictationStatus = { kind: "idle" } | { kind: "starting" } | { kind: "listening"; pending: boolean } | { kind: "problem"; problem: DictationProblem };

export type Dictation = {
  /** Erst nach dem Mounten bekannt (kein Unterschied zwischen Server- und Browser-HTML). */
  supported: boolean;
  status: DictationStatus;
  active: boolean;
  start: (fieldWasFocused: boolean) => void;
  stop: () => void;
  /** Aus dem onChange des Felds: Handbearbeitung während des Diktats. */
  userEdited: (value: string, caret: number) => void;
};

/**
 * Steuert eine Erkennung für ein Textfeld. Android-Chrome beendet jede
 * Sitzung nach einer Sprechpause von selbst (und `continuous` ist dort
 * unzuverlässig): Solange niemand „Stopp“ getippt hat, startet hier eine neue
 * Sitzung; nach MAX_SILENT_SESSIONS Sitzungen ohne ein Wort ist Schluss.
 */
export function useDictation({
  getField,
  value,
  setValue,
  maxLength = null,
  onStart,
}: {
  getField: () => HTMLTextAreaElement | HTMLInputElement | null;
  value: string;
  setValue: (v: string) => void;
  maxLength?: number | null;
  onStart?: () => void;
}): Dictation {
  // Feature-Erkennung erst im Browser: Server-HTML und erstes Rendern ohne Knopf (keine Hydration-Abweichung).
  const supported = useSyncExternalStore(
    noop,
    () => recognitionCtor() !== null,
    () => false,
  );
  const [status, setStatus] = useState<DictationStatus>({ kind: "idle" });
  const rec = useRef<Recognition | null>(null);
  const wanted = useRef(false);
  const model = useRef<DictationModel | null>(null);
  const heard = useRef(false);
  const silent = useRef(0);
  const problem = useRef<DictationProblem | null>(null);
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const apply = useCallback(
    (next: DictationModel) => {
      model.current = next;
      setValue(next.value);
    },
    [setValue],
  );

  const finish = useCallback((p: DictationProblem | null) => {
    wanted.current = false;
    problem.current = p;
    setStatus(p ? { kind: "problem", problem: p } : { kind: "idle" });
  }, []);

  const startSession = useCallback(() => {
    // Neue Sitzung je Sprechpause (Android) — rekursiv aus onend, solange niemand „Stopp“ getippt hat.
    const open = (): void => {
      const Ctor = recognitionCtor();
      if (!Ctor) return finish("failed");
      const r = new Ctor();
      r.lang = speechLang(document.documentElement.lang);
      r.interimResults = true;
      // Android: kurze Sitzungen (continuous dort fehlerhaft, Neustart hier); am Rechner durchgehend.
      r.continuous = !/Android/i.test(navigator.userAgent);
      r.maxAlternatives = 1;
      heard.current = false;
      r.onstart = () => setStatus((s) => (s.kind === "problem" ? s : { kind: "listening", pending: false }));
      r.onresult = (e) => {
        if (!model.current) return;
        const next = dictationReducer(model.current, { type: "result", resultIndex: e.resultIndex, results: snapshot(e.results) });
        if (next.value !== model.current.value || next.liveLen > 0) heard.current = true;
        apply(next);
        if (wanted.current) setStatus({ kind: "listening", pending: dictationPending(next) });
      };
      r.onerror = (e) => {
        const p = dictationProblem(e.error);
        // „no-speech“ zählt nur als stille Sitzung; erst mehrere hintereinander beenden das Diktat.
        if (p === null || p === "no-speech") return;
        finish(p);
      };
      r.onend = () => {
        if (rec.current === r) rec.current = null;
        if (model.current) model.current = dictationReducer(model.current, { type: "sessionEnd" });
        if (!wanted.current) {
          if (!problem.current) setStatus({ kind: "idle" });
          return;
        }
        silent.current = heard.current ? 0 : silent.current + 1;
        if (silent.current >= MAX_SILENT_SESSIONS) return finish("no-speech");
        open();
      };
      rec.current = r;
      try {
        r.start();
      } catch {
        rec.current = null;
        finish("failed");
      }
    };
    open();
  }, [apply, finish]);

  const stop = useCallback(() => {
    wanted.current = false;
    // stop() liefert noch das letzte Endergebnis, dann onend.
    rec.current?.stop();
    if (!rec.current) setStatus((s) => (s.kind === "problem" ? s : { kind: "idle" }));
  }, []);

  const start = useCallback(
    (fieldWasFocused: boolean) => {
      if (wanted.current) return;
      const field = getField();
      const current = valueRef.current;
      // Cursor nur, wenn die Person gerade im Feld war; sonst ans Ende.
      const caret = fieldWasFocused && field ? (field.selectionEnd ?? current.length) : current.length;
      model.current = startDictation(current, caret, maxLength);
      wanted.current = true;
      silent.current = 0;
      problem.current = null;
      setStatus({ kind: "starting" });
      onStart?.();
      startSession();
    },
    [getField, maxLength, onStart, startSession],
  );

  const userEdited = useCallback((v: string, caret: number) => {
    if (model.current && (wanted.current || rec.current)) model.current = dictationReducer(model.current, { type: "edit", value: v, caret });
  }, []);

  useEffect(() => {
    // App im Hintergrund: Diktat beenden (der Browser würde ohnehin abbrechen und ein Neustart dort scheitern).
    const onHide = () => {
      if (document.visibilityState === "hidden") stop();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      wanted.current = false;
      rec.current?.abort();
      rec.current = null;
    };
  }, [stop]);

  const active = status.kind === "starting" || status.kind === "listening";
  return { supported, status, active, start, stop, userEdited };
}

function MicIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <rect x="7" y="2.5" width="6" height="10" rx="3" />
      <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" />
    </svg>
  );
}

/**
 * Knopf „Diktieren“ bzw. während des Diktats die Leiste „Diktat läuft ·
 * Stopp“. Der Knopf nimmt dem Feld den Fokus (die Tastatur am Handy geht zu
 * und springt nicht auf). `highlight`: Verknüpfung „Diktieren“ der App —
 * starten darf der Browser erst nach einem Tipp, also auffällig statt automatisch.
 */
export function DictationControl({ d, highlight = false }: { d: Dictation; highlight?: boolean }) {
  const fieldFocused = useRef(false);
  // Hervorhebung nur bis zum ersten Tipp — danach ist klar, wo der Knopf ist.
  const [used, setUsed] = useState(false);
  const emphasize = highlight && !used;
  if (!d.supported) return null;
  if (d.active) {
    const listening = d.status.kind === "listening";
    return (
      <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-danger/40 bg-danger/10 p-2" role="group" aria-label="Diktat" data-testid="dictation-running">
        <span className="inline-flex min-w-0 flex-1 items-center gap-2 text-sm font-medium" role="status">
          <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-danger" aria-hidden="true" />
          <span>
            Diktat läuft
            <span className="font-normal text-muted" data-testid="dictation-state">
              {" "}
              · {!listening ? "startet …" : d.status.kind === "listening" && d.status.pending ? "erkennt …" : "hört zu"}
            </span>
          </span>
        </span>
        <button type="button" className="btn-primary min-h-11 sm:min-h-0" onClick={d.stop} data-testid="dictation-stop">
          Stopp
        </button>
      </div>
    );
  }
  return (
    <>
      <button
        type="button"
        className={`${emphasize ? "btn-primary" : "btn"} inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 px-3 sm:min-h-0`}
        // Vor dem Fokuswechsel merken, ob die Person im Feld war (dann an ihrem Cursor einfügen).
        onPointerDown={() => {
          const a = document.activeElement;
          fieldFocused.current = a instanceof HTMLTextAreaElement || a instanceof HTMLInputElement ? a.id === "quick-note-content" : false;
        }}
        onClick={() => {
          setUsed(true);
          d.start(fieldFocused.current);
          fieldFocused.current = false;
        }}
        title="Diktieren: Text läuft beim Sprechen ins Feld"
        data-testid="dictation-start"
      >
        <MicIcon />
        {/* Am Handy nur das Mikrofon: Mit Beschriftung blieb dem Textfeld daneben nur die halbe Breite.
            Hervorgehoben (Verknüpfung „Diktieren“) steht die Beschriftung auch dort. */}
        <span className={`text-sm ${emphasize ? "" : "max-sm:sr-only"}`}>Diktieren</span>
      </button>
      {emphasize && (
        <p className="basis-full text-sm text-muted" data-testid="dictation-hint">
          Tippe auf <strong>Diktieren</strong> und sprich — der Text erscheint im Feld. Danach korrigieren und sichern.
        </p>
      )}
      {d.status.kind === "problem" && (
        <p role="alert" className="basis-full text-sm text-danger" data-testid="dictation-error">
          {dictationMessage(d.status.problem)} <HelpLink to="diktieren" label="Hilfe" className="text-sm" />
        </p>
      )}
    </>
  );
}
