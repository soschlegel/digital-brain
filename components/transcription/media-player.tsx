"use client";

import { useEffect, useRef } from "react";

import { timeFromHash } from "@/lib/transcription/format";

/** Ereignis, mit dem Zeitmarken (TranscriptText) den Player springen lassen. */
export const SEEK_EVENT = "digitalbrain:media-seek";

export type SeekDetail = { playerId: string; time: number };

/** Springt im Player `playerId` an die Stelle `time` (Sekunden). */
export function seekMedia(playerId: string, time: number): void {
  window.dispatchEvent(new CustomEvent<SeekDetail>(SEEK_EVENT, { detail: { playerId, time } }));
}

/**
 * Eingebauter Player für Audio und Video (natives `<audio>`/`<video>`). Die
 * Inhaltsroute beantwortet Range-Anfragen (206) — Spulen lädt nur das
 * Nötige. `#t=75` in der Adresse (Treffer der Suche) springt beim Öffnen an
 * die Stelle, ebenso jede Zeitmarke des Transkripts.
 */
export function MediaPlayer({ id, src, kind, title }: { id: string; src: string; kind: "audio" | "video"; title: string }) {
  const ref = useRef<HTMLMediaElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const jump = (time: number, play: boolean) => {
      const apply = () => {
        el.currentTime = time;
        if (play) void el.play().catch(() => undefined);
      };
      // Vor den Metadaten ist currentTime nicht immer setzbar.
      if (el.readyState >= 1) apply();
      else el.addEventListener("loadedmetadata", apply, { once: true });
    };
    const fromHash = () => {
      const t = timeFromHash(window.location.hash);
      if (t !== null) {
        jump(t, false);
        el.scrollIntoView({ block: "nearest" });
      }
    };
    fromHash();
    const onSeek = (e: Event) => {
      const d = (e as CustomEvent<SeekDetail>).detail;
      if (d?.playerId === id) jump(d.time, true);
    };
    window.addEventListener(SEEK_EVENT, onSeek);
    window.addEventListener("hashchange", fromHash);
    return () => {
      window.removeEventListener(SEEK_EVENT, onSeek);
      window.removeEventListener("hashchange", fromHash);
    };
  }, [id]);

  return kind === "video" ? (
    <video
      id={id}
      ref={(el) => {
        ref.current = el;
      }}
      src={src}
      controls
      preload="metadata"
      playsInline
      className="max-h-[70vh] w-full max-w-3xl rounded border border-line bg-black"
      data-testid="media-player"
      aria-label={title}
    />
  ) : (
    <audio
      id={id}
      ref={(el) => {
        ref.current = el;
      }}
      src={src}
      controls
      preload="metadata"
      className="w-full max-w-3xl"
      data-testid="media-player"
      aria-label={title}
    />
  );
}
