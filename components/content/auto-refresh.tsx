"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useRealtime, useRealtimeConnect, useRealtimeStatus } from "@/components/realtime/realtime-provider";

/**
 * Lädt die Seite (Server-Komponenten) neu, solange `active` gilt — z. B.
 * bis die Indexierung durch ist. Mit Echtzeitkanal auf das Ereignis
 * „rag.indexed“ (kommt nur für lesbare Quellen) und nach jedem Verbinden
 * (falls es davor schon fertig wurde); ohne Verbindung als Rückfall im Takt
 * `intervalMs`, mit Verbindung nur alle 15 s als Sicherheitsnetz.
 */
export function AutoRefresh({ active, intervalMs = 2500 }: { active: boolean; intervalMs?: number }) {
  const router = useRouter();
  const status = useRealtimeStatus();
  useRealtime("rag.indexed", () => {
    if (active) router.refresh();
  });
  useRealtimeConnect(() => {
    if (active) router.refresh();
  });
  useEffect(() => {
    if (!active) return;
    // Bei offener Verbindung nur noch selten als Sicherheitsnetz.
    const t = setInterval(() => router.refresh(), status === "open" ? Math.max(intervalMs, 15_000) : intervalMs);
    return () => clearInterval(t);
  }, [active, intervalMs, router, status]);
  return null;
}
