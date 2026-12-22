"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { VoiceNoteState } from "@/app/(app)/overview-actions";
import { putFile } from "@/components/content/upload-client";
import { formatClock } from "@/lib/transcription/format";
import { VOICE_FOLDER, VOICE_FORMATS, VOICE_MAX_SECONDS, VOICE_MIN_SECONDS, voiceExtension, voiceFileName } from "@/lib/capture/voice-limits";

type Phase =
  | { kind: "idle" }
  | { kind: "asking" }
  | { kind: "recording"; startedAt: number }
  | { kind: "saving" }
  | { kind: "error"; message: string };

/** Verständliche Meldung zu einem Fehler von getUserMedia. */
function micError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Kein Zugriff aufs Mikrofon. Erlaube ihn für Digital Brain in den Einstellungen des Browsers bzw. der App und versuch es noch einmal.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") return "Kein Mikrofon gefunden.";
  if (name === "NotReadableError") return "Das Mikrofon wird gerade von einer anderen App benutzt.";
  return "Die Aufnahme ließ sich nicht starten.";
}

function supported(): boolean {
  return typeof window !== "undefined" && typeof window.MediaRecorder === "function" && Boolean(navigator.mediaDevices?.getUserMedia);
}

/**
 * Mikrofonknopf der Schnelleingabe (docs/komponenten/schnelleingang.md):
 * Aufnahme im Browser (MediaRecorder), höchstens 5 Minuten, dann als
 * Audiodatei über den normalen Upload (PUT /api/files, Größen- und
 * Typprüfung dort) in den Ordner „Sprachnotizen“ am Eingang. Danach stößt
 * `start` die vorhandene Transkription an; die Notiz entsteht im Hintergrund.
 * Nichts verlässt das Gerät, bevor „Stopp“ gedrückt ist; „Abbrechen“ verwirft.
 */
export function VoiceRecorder({
  place,
  getWofuer,
  start,
  onSaved,
  autoStart = false,
}: {
  place: { projectId: string; topicId: string | null };
  getWofuer: () => string;
  start: (input: { fileId: string; wofuer: string }) => Promise<VoiceNoteState>;
  onSaved: (res: VoiceNoteState & { fileId: string }) => void;
  autoStart?: boolean;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [elapsed, setElapsed] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const canceled = useRef(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAt = useRef(0);

  const release = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  // Seite verlassen während der Aufnahme: Mikrofon freigeben, nichts hochladen.
  useEffect(
    () => () => {
      canceled.current = true;
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      release();
    },
    [release],
  );

  const upload = useCallback(
    async (blob: Blob, mime: string, seconds: number) => {
      if (seconds < VOICE_MIN_SECONDS || blob.size === 0) {
        setPhase({ kind: "error", message: "Die Aufnahme war zu kurz und wurde verworfen." });
        return;
      }
      setPhase({ kind: "saving" });
      const name = voiceFileName(new Date(), voiceExtension(mime));
      const q = new URLSearchParams({ projectId: place.projectId, folder: VOICE_FOLDER, name });
      if (place.topicId) q.set("topicId", place.topicId);
      try {
        const res = (await putFile(`/api/files?${q.toString()}`, new File([blob], name, { type: mime.split(";")[0] }), () => undefined)) as { id?: string } | null;
        if (!res?.id) throw new Error("Hochladen fehlgeschlagen.");
        const started = await start({ fileId: res.id, wofuer: getWofuer() });
        if (!started.ok) {
          setPhase({ kind: "error", message: `Aufnahme gesichert, aber nicht in Text umgewandelt: ${started.error ?? "unbekannter Fehler"}` });
          onSaved({ ...started, fileId: res.id });
          return;
        }
        setPhase({ kind: "idle" });
        onSaved({ ...started, fileId: res.id });
      } catch (err) {
        setPhase({ kind: "error", message: `Aufnahme nicht gesichert: ${err instanceof Error ? err.message : "Fehler beim Hochladen"}` });
      }
    },
    [place, start, getWofuer, onSaved],
  );

  const stop = useCallback(() => {
    const r = recorder.current;
    if (r && r.state !== "inactive") r.stop();
  }, []);

  const begin = useCallback(async () => {
    if (!supported()) {
      setPhase({ kind: "error", message: "Dieser Browser kann hier nicht aufnehmen." });
      return;
    }
    setPhase({ kind: "asking" });
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      setPhase({ kind: "error", message: micError(err) });
      return;
    }
    const format = VOICE_FORMATS.find((f) => MediaRecorder.isTypeSupported(f.mime));
    let r: MediaRecorder;
    try {
      r = format ? new MediaRecorder(media, { mimeType: format.mime }) : new MediaRecorder(media);
    } catch {
      media.getTracks().forEach((t) => t.stop());
      setPhase({ kind: "error", message: "Dieser Browser kann hier nicht aufnehmen." });
      return;
    }
    stream.current = media;
    recorder.current = r;
    chunks.current = [];
    canceled.current = false;
    r.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.current.push(e.data);
    };
    r.onstop = () => {
      const seconds = (Date.now() - startedAt.current) / 1000;
      release();
      recorder.current = null;
      if (canceled.current) return;
      const mime = r.mimeType || format?.mime || "audio/webm";
      void upload(new Blob(chunks.current, { type: mime }), mime, seconds);
    };
    startedAt.current = Date.now();
    setElapsed(0);
    r.start(1000);
    setPhase({ kind: "recording", startedAt: startedAt.current });
    timer.current = setInterval(() => {
      const s = (Date.now() - startedAt.current) / 1000;
      setElapsed(s);
      if (s >= VOICE_MAX_SECONDS) stop();
    }, 250);
  }, [release, stop, upload]);

  const cancel = useCallback(() => {
    canceled.current = true;
    stop();
    release();
    setPhase({ kind: "idle" });
  }, [release, stop]);

  // Verknüpfung „Sprachnotiz“ der installierten App: gleich aufnehmen (der Browser fragt beim ersten Mal nach der Erlaubnis).
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || autoStarted.current) return;
    autoStarted.current = true;
    void begin();
  }, [autoStart, begin]);

  if (phase.kind === "recording") {
    const left = Math.max(0, VOICE_MAX_SECONDS - elapsed);
    return (
      <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-danger/40 bg-danger/10 p-2" role="group" aria-label="Aufnahme" data-testid="voice-recording">
        <span className="inline-flex items-center gap-2 text-sm font-medium" aria-live="off">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-danger" aria-hidden="true" />
          Aufnahme läuft · <span data-testid="voice-elapsed">{formatClock(elapsed)}</span>
          {left <= 30 && <span className="text-xs text-muted">(noch {Math.ceil(left)} s)</span>}
        </span>
        <span className="ml-auto flex gap-2">
          <button type="button" className="btn-primary" onClick={stop} data-testid="voice-stop">
            Stopp
          </button>
          <button type="button" className="btn" onClick={cancel} data-testid="voice-cancel">
            Abbrechen
          </button>
        </span>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        className="btn inline-flex shrink-0 items-center justify-center gap-2 px-3"
        onClick={() => void begin()}
        disabled={phase.kind === "asking" || phase.kind === "saving"}
        aria-label="Sprachnotiz aufnehmen"
        title="Sprachnotiz aufnehmen (höchstens 5 Minuten)"
        data-testid="voice-start"
      >
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <rect x="7" y="2.5" width="6" height="10" rx="3" />
          <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" />
        </svg>
        {phase.kind === "asking" ? <span className="text-sm">Mikrofon …</span> : phase.kind === "saving" ? <span className="text-sm">Sichert …</span> : null}
      </button>
      {phase.kind === "error" && (
        <span role="alert" className="basis-full text-sm text-danger" data-testid="voice-error">
          {phase.message}
        </span>
      )}
    </>
  );
}
