"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Lädt die Seite (Server-Komponenten) in Abständen neu, solange `active`
 * gilt — z. B. bis die Indexierung durch ist. Ersatz, bis der Bereich
 * Echtzeit (WebSocket) Ereignisse wie "rag.indexed" in den Browser bringt.
 */
export function AutoRefresh({ active, intervalMs = 2500 }: { active: boolean; intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), intervalMs);
    return () => clearInterval(t);
  }, [active, intervalMs, router]);
  return null;
}
