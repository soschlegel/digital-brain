"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useRealtime } from "@/components/realtime/realtime-provider";

type Target = { type: "NOTE" | "BOOKMARK"; id: string; href?: string };
type Item = { type: string; id: string; title: string; href: string; place: string };

/** Nachfragen nach dem Sichern (ms), falls kein Echtzeit-Ereignis kommt — danach Ruhe. */
const RETRY_MS = [2500, 6000, 12_000, 25_000];

/**
 * Hinweis nach dem Sichern in der Schnelleingabe: „Ähnlich: <Titel> (+2)“,
 * sobald der neue Eintrag indexiert ist (Worker, meist Sekunden). Fragt
 * `GET /api/aehnliches` — kein Modellaufruf, nur gespeicherte Vektoren —
 * beim Ereignis „rag.indexed“ für genau diesen Eintrag und als Rückfall
 * wenige Male in wachsendem Abstand. Blockiert nichts; ohne Treffer bleibt
 * die Zeile leer. Ein neuer Eintrag ersetzt den Hinweis.
 */
export function SimilarHint({ target }: { target: Target | null }) {
  const [result, setResult] = useState<{ key: string; items: Item[] } | null>(null);
  const [tick, setTick] = useState(0);
  const type = target?.type ?? null;
  const id = target?.id ?? null;
  const key = type && id ? `${type}:${id}` : null;

  useRealtime("rag.indexed", (data) => {
    if (data.sourceId === id && data.sourceType === type) setTick((t) => t + 1);
  });

  useEffect(() => {
    if (!type || !id || !key) return;
    let done = false;
    const ctrl = new AbortController();
    const ask = async () => {
      if (done) return;
      try {
        const res = await fetch(`/api/aehnliches?type=${type}&id=${encodeURIComponent(id)}`, { signal: ctrl.signal, cache: "no-store" });
        if (!res.ok) {
          done = true;
          return;
        }
        const body = (await res.json()) as { state: string; items: Item[] };
        if (body.state === "pending") return;
        done = true;
        setResult({ key, items: body.items });
      } catch {
        // Abgebrochen oder offline: einfach kein Hinweis.
      }
    };
    void ask();
    const timers = RETRY_MS.map((ms) => setTimeout(() => void ask(), ms));
    return () => {
      done = true;
      ctrl.abort();
      timers.forEach(clearTimeout);
    };
    // tick: Ereignis „rag.indexed“ → sofort neu fragen.
  }, [key, type, id, tick]);

  const items = result && result.key === key ? result.items : [];
  const [first, ...rest] = items;
  // Dasselbe Element immer da (aria-live meldet nur Änderungen in einem
  // vorhandenen Bereich); leer außerhalb des Flusses, damit es keinen Abstand kostet.
  return (
    <p aria-live="polite" className={first ? "-mt-1 min-w-0 text-xs text-muted [overflow-wrap:anywhere]" : "sr-only"} data-testid={first ? "quick-similar" : "quick-similar-empty"}>
      {first && target && (
        <>
          Ähnlich:{" "}
          <Link href={first.href} className="link font-medium" data-testid="quick-similar-link">
            {first.title}
          </Link>
          {rest.length > 0 &&
            (target.href ? (
              <>
                {" "}
                (
                <Link href={target.href} className="link" aria-label={`${rest.length} weitere ähnliche beim neuen Eintrag ansehen`}>
                  +{rest.length}
                </Link>
                )
              </>
            ) : (
              ` (+${rest.length})`
            ))}
        </>
      )}
    </p>
  );
}
