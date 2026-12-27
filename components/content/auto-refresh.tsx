"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { serverReachable } from "@/components/connection";
import { useRealtime, useRealtimeConnect, useRealtimeStatus } from "@/components/realtime/realtime-provider";

/**
 * Lädt die Seite (Server-Komponenten) neu, solange `active` gilt — z. B.
 * bis die Indexierung durch ist. Mit Echtzeitkanal auf das Ereignis
 * „rag.indexed“ (kommt nur für lesbare Quellen) und nach jedem Verbinden
 * (falls es davor schon fertig wurde); ohne Verbindung als Rückfall im Takt
 * `intervalMs`, mit Verbindung nur alle 15 s als Sicherheitsnetz.
 * `sourceId`: Gewartet wird nur auf den Index genau dieser Quelle. Dann zählen
 * Ereignisse anderer Quellen nicht, und weil das eigene sicher kommt, reicht
 * bei offener Verbindung ein Netz je Minute: Ein Häkchen in einer Notiz
 * verschiebt den Index um 20 s, das 15-s-Netz lud sie dabei jedes Mal umsonst.
 */
export function AutoRefresh({ active, intervalMs = 2500, sourceId }: { active: boolean; intervalMs?: number; sourceId?: string }) {
  const router = useRouter();
  const status = useRealtimeStatus();
  useRealtime("rag.indexed", (data) => {
    if (active && (!sourceId || data.sourceId === sourceId)) router.refresh();
  });
  useRealtimeConnect(() => {
    if (active) router.refresh();
  });
  // Aufholen nach dem Einhängen: Wird der Index fertig, nachdem der Server die
  // Seite gerendert hat, aber bevor diese Komponente zuhört, käme das Ereignis
  // nie an und das Abzeichen bliebe bis zum Minuten-Netz stehen. Nur beim
  // Einhängen mit `active` — wird `active` später wahr (Häkchen in der
  // offenen Notiz), hört die Komponente schon zu und es bleibt bei einer Ladung.
  const mountedActive = useRef(active && Boolean(sourceId));
  useEffect(() => {
    if (!mountedActive.current) return;
    const t = setTimeout(() => {
      void serverReachable().then((ok) => {
        if (ok) router.refresh();
      });
    }, 3000);
    return () => clearTimeout(t);
  }, [router]);
  useEffect(() => {
    if (!active) return;
    // Bei offener Verbindung nur noch selten als Sicherheitsnetz.
    const open = status === "open";
    let stopped = false;
    let asking = false;
    const tick = async () => {
      if (open) return router.refresh();
      // Ist der Server weg, würde aus dem Neuladen die Fehlerseite des Browsers.
      if (asking) return;
      asking = true;
      const ok = await serverReachable();
      asking = false;
      if (ok && !stopped) router.refresh();
    };
    const t = setInterval(() => void tick(), open ? Math.max(intervalMs, sourceId ? 60_000 : 15_000) : intervalMs);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [active, intervalMs, router, sourceId, status]);
  return null;
}
