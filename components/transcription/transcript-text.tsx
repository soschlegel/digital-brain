"use client";

import { useState } from "react";

import { formatClock, paragraphsOf, timeHash, transcriptText, type TranscriptSegment } from "@/lib/transcription/format";

import { seekMedia } from "./media-player";

/**
 * Transkript als Absätze mit anklickbaren Zeitmarken. Ein Klick springt im
 * Player (`playerId`) an die Stelle und schreibt `#t=…` in die Adresse
 * (Link auf die Stelle). Text nur als Text — er stammt aus einer Maschine.
 * Nicht an Dateien gebunden: braucht nur Abschnitte und einen Player.
 */
export function TranscriptText({ segments, playerId }: { segments: TranscriptSegment[]; playerId?: string }) {
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  const paragraphs = paragraphsOf(segments);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(transcriptText(segments));
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
    setTimeout(() => setCopied(null), 2500);
  };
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
      <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto rounded-md border border-line bg-bg p-3 text-sm" data-testid="transcript-text">
        {paragraphs.map((p, i) => (
          <p key={i} className="flex gap-2">
            {playerId ? (
              <a
                href={timeHash(p.start)}
                className="link shrink-0 font-mono text-xs tabular-nums max-md:inline-flex max-md:min-h-11 max-md:items-start"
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
