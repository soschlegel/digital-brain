"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { youtubeTimeUrl } from "@/lib/bookmarks/youtube";
import { formatClock, paragraphsOf, timeFromHash, timeHash, transcriptText, type TranscriptSegment } from "@/lib/transcription/format";

import { seekMedia } from "./media-player";

/** Die Adresse wird nur beim Rendern gelesen; Sprünge darin lösen nichts aus. */
function subscribeNothing(): () => void {
  return () => {};
}

function readHash(): string {
  return window.location.hash;
}

/** Index des letzten Absatzes, der vor der Zeit (mit 0,5 s Spielraum) beginnt. */
function paragraphAt(paragraphs: { start: number }[], t: number | null): number | null {
  if (t === null) return null;
  let idx = -1;
  paragraphs.forEach((p, i) => {
    if (p.start <= t + 0.5) idx = i;
  });
  return idx < 0 ? null : idx;
}

/**
 * Transkript als Absätze mit anklickbaren Zeitmarken. Ein Klick springt im
 * Player (`playerId`) an die Stelle und schreibt `#t=…` in die Adresse
 * (Link auf die Stelle). Text nur als Text — er stammt aus einer Maschine.
 * Nicht an Dateien gebunden: braucht nur Abschnitte und einen Player.
 *
 * Mit `youtubeVideoId` (Transkript eines Links) gibt es keinen Player: Die
 * Zeitmarke öffnet das Video bei YouTube an der Stelle (neuer Tab, ohne
 * Referrer — kein eingebetteter Player, die CSP bleibt unverändert). Ein
 * `#t=…` in der Adresse (Suchtreffer) hebt den passenden Absatz hervor.
 */
export function TranscriptText({ segments, playerId, youtubeVideoId }: { segments: TranscriptSegment[]; playerId?: string; youtubeVideoId?: string }) {
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const paragraphs = paragraphsOf(segments);
  // Sprungziel `#t=…` aus der Adresse (Suchtreffer) — erst im Browser bekannt.
  const hash = useSyncExternalStore(subscribeNothing, readHash, () => "");
  const current = youtubeVideoId ? paragraphAt(paragraphs, timeFromHash(hash)) : null;

  // Hervorgehobenen Absatz einmal in den Blick holen (der Wert steht nach der
  // Hydration fest; die Absätze ändern sich nicht, solange die Seite steht).
  useEffect(() => {
    if (current === null) return;
    box.current?.querySelector<HTMLElement>(`[data-index="${current}"]`)?.scrollIntoView({ block: "center" });
  }, [current]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(transcriptText(segments));
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
    setTimeout(() => setCopied(null), 2500);
  };
  const timeClass = "link shrink-0 font-mono text-xs tabular-nums max-md:inline-flex max-md:min-h-11 max-md:items-start";
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn" onClick={() => void copy()} data-testid="transcript-copy">
          Kopieren
        </button>
        <span role="status" className="text-xs text-muted">
          {copied === "ok" ? "Kopiert." : copied === "fail" ? "Kopieren nicht möglich — Text markieren und kopieren." : ""}
        </span>
      </div>
      <div ref={box} className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto rounded-md border border-line bg-bg p-3 text-sm" data-testid="transcript-text">
        {paragraphs.map((p, i) => (
          <p key={i} className={`flex gap-2 ${current === i ? "rounded bg-accent-50 outline outline-1 outline-accent-500" : ""}`} data-index={i} data-current={current === i ? "true" : undefined}>
            {youtubeVideoId ? (
              <a
                href={youtubeTimeUrl(youtubeVideoId, p.start)}
                target="_blank"
                rel="noopener noreferrer"
                className={timeClass}
                data-testid="transcript-time"
                data-time={p.start}
                title={`Bei YouTube ab ${formatClock(p.start)} öffnen`}
              >
                {formatClock(p.start)} ↗
              </a>
            ) : playerId ? (
              <a
                href={timeHash(p.start)}
                className={timeClass}
                data-testid="transcript-time"
                data-time={p.start}
                onClick={(e) => {
                  e.preventDefault();
                  history.replaceState(null, "", timeHash(p.start));
                  seekMedia(playerId, p.start);
                }}
              >
                {formatClock(p.start)}
              </a>
            ) : (
              <span className="shrink-0 font-mono text-xs tabular-nums text-muted">{formatClock(p.start)}</span>
            )}
            <span className="min-w-0 whitespace-pre-line">{p.text}</span>
          </p>
        ))}
      </div>
    </div>
  );
}
