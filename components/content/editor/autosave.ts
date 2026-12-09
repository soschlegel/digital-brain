"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** Entprellung des automatischen Speicherns nach der letzten Eingabe. */
export const AUTOSAVE_DELAY_MS = 2000;
/** fetch mit `keepalive` darf höchstens ~64 KB Rumpf haben (Browser-Grenze). */
const KEEPALIVE_MAX_BYTES = 60 * 1024;

export type SaveStatus =
  | { state: "saved"; version: number }
  | { state: "dirty" }
  | { state: "saving" }
  | { state: "offline" }
  | { state: "conflict"; message: string }
  | { state: "error"; message: string };

export function saveStatusText(s: SaveStatus): string {
  switch (s.state) {
    case "saved":
      return `Gespeichert · Version ${s.version}`;
    case "dirty":
      return "Nicht gespeichert";
    case "saving":
      return "Speichert …";
    case "offline":
      return "Offline — wird gespeichert, sobald die Verbindung zurück ist";
    case "conflict":
      return "Konflikt — nicht gespeichert";
    case "error":
      return `Nicht gespeichert: ${s.message}`;
  }
}

type Draft = { title: string; content: string };
type Saved = Draft & { version: number };

/**
 * Speichern einer Notiz im Editor: automatisch 2 s nach der letzten Eingabe
 * (`autosave: true` — der Server fasst solche Stände zusammen), sofort beim
 * Verbergen/Verlassen der Seite (soweit der Browser es zulässt: `keepalive`)
 * und explizit (Knopf, Strg+S → feste Version). Ein Konflikt (409) stoppt
 * das automatische Speichern; nichts wird überschrieben.
 */
export function useNoteSaver({ noteId, initial, getDraft }: { noteId: string; initial: Saved; getDraft: () => Draft }) {
  const saved = useRef<Saved>(initial);
  const [status, setStatus] = useState<SaveStatus>({ state: "saved", version: initial.version });
  // Sofort lesbar (nicht erst nach dem nächsten Rendern).
  const statusRef = useRef(status);
  const updateStatus = useCallback((s: SaveStatus) => {
    statusRef.current = s;
    setStatus(s);
  }, []);
  const currentState = () => statusRef.current.state;
  const inFlight = useRef(false);
  const again = useRef<null | { autosave: boolean }>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const getDraftRef = useRef(getDraft);
  // Nach dem Rendern, aber vor allen Effekten und Ereignissen nachführen.
  useLayoutEffect(() => {
    getDraftRef.current = getDraft;
  });

  const isDirty = useCallback(() => {
    const d = getDraftRef.current();
    return d.title !== saved.current.title || d.content !== saved.current.content;
  }, []);

  // run und schedule rufen sich gegenseitig auf (Nachspeichern, neuer Timer):
  // über eine Ref, damit keine Funktion vor ihrer Deklaration gebraucht wird.
  const runRef = useRef<(opts: { autosave: boolean; keepalive?: boolean }) => Promise<boolean>>(async () => false);

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void runRef.current({ autosave: true }), AUTOSAVE_DELAY_MS);
  }, []);

  const run = useCallback(
    async (opts: { autosave: boolean; keepalive?: boolean }): Promise<boolean> => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      if (statusRef.current.state === "conflict") return false;
      if (inFlight.current) {
        // Nach der laufenden Speicherung erneut (explizit hat Vorrang).
        again.current = { autosave: Boolean(again.current?.autosave ?? true) && opts.autosave };
        return false;
      }
      const draft = getDraftRef.current();
      const dirty = draft.title !== saved.current.title || draft.content !== saved.current.content;
      if (opts.autosave && !dirty) return true;
      if (!draft.title.trim()) {
        updateStatus({ state: "error", message: "Titel fehlt." });
        return false;
      }
      inFlight.current = true;
      updateStatus({ state: "saving" });
      const body = JSON.stringify({ title: draft.title, content: draft.content, baseVersion: saved.current.version, autosave: opts.autosave });
      let ok = false;
      try {
        const res = await fetch(`/api/notizen/${encodeURIComponent(noteId)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body,
          credentials: "same-origin",
          keepalive: Boolean(opts.keepalive) && body.length < KEEPALIVE_MAX_BYTES,
        });
        const data = (await res.json().catch(() => ({}))) as { version?: number; error?: string };
        if (res.ok && typeof data.version === "number") {
          saved.current = { ...draft, version: data.version };
          ok = true;
          updateStatus(isDirty() ? { state: "dirty" } : { state: "saved", version: data.version });
        } else if (res.status === 409) {
          updateStatus({ state: "conflict", message: data.error ?? "Die Notiz wurde inzwischen geändert." });
        } else {
          updateStatus({ state: "error", message: data.error ?? `Fehler ${res.status}` });
        }
      } catch {
        updateStatus(navigator.onLine === false ? { state: "offline" } : { state: "error", message: "Keine Verbindung zum Server." });
      } finally {
        inFlight.current = false;
      }
      const next = again.current;
      again.current = null;
      // Über eine Funktion gelesen: statusRef ändert sich während des await.
      if (next && currentState() !== "conflict") void runRef.current(next);
      else if (ok && isDirty()) schedule();
      return ok;
    },
    [noteId, isDirty, schedule, updateStatus],
  );
  useEffect(() => {
    runRef.current = run;
  }, [run]);

  /** Nach jeder Eingabe aufrufen. */
  const changed = useCallback(() => {
    const s = statusRef.current.state;
    if (s === "conflict") return;
    if (!isDirty()) {
      if (s === "dirty" || s === "error") updateStatus({ state: "saved", version: saved.current.version });
      if (timer.current) clearTimeout(timer.current);
      return;
    }
    if (s !== "saving" && s !== "offline") updateStatus({ state: "dirty" });
    schedule();
  }, [isDirty, schedule, updateStatus]);

  // Wieder online → nachholen.
  useEffect(() => {
    const onOnline = () => {
      if (isDirty()) void run({ autosave: true });
    };
    const onOffline = () => {
      if (isDirty() && statusRef.current.state !== "conflict") updateStatus({ state: "offline" });
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [isDirty, run, updateStatus]);

  // Seite wird verborgen oder verlassen → sofort speichern (keepalive).
  useEffect(() => {
    const flush = () => {
      if (isDirty() && !inFlight.current) void run({ autosave: true, keepalive: true });
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
  }, [isDirty, run]);

  // Warnung beim Verlassen mit ungespeicherten Änderungen.
  const allowLeave = useRef(false);
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (allowLeave.current) return;
      if (isDirty() || inFlight.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return {
    status,
    /** Zuletzt gespeicherte Versionsnummer (Basis für den Konfliktschutz). */
    savedVersion: () => saved.current.version,
    saving: inFlight,
    changed,
    isDirty,
    /** Explizit speichern (feste Version). */
    saveNow: () => run({ autosave: false }),
    /** Verlassen ohne Warnung (z. B. nach „als Kopie sichern“ oder bewusstem Verwerfen). */
    allowLeave: () => {
      allowLeave.current = true;
    },
  };
}
