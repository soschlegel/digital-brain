"use client";

import { useState } from "react";

import { useRealtime, useRealtimeStatus } from "@/components/realtime/realtime-provider";

export type DiagramRemote = { kind: "updated"; version: number } | { kind: "moved" } | { kind: "deleted" };

/**
 * Merkt sich, ob die Grafik woanders (anderer Tab, anderer Nutzer, MCP)
 * geändert, verschoben oder gelöscht wurde, während sie hier bearbeitet wird.
 * Der Editor-Inhalt wird NIE überschrieben — wie im Notiz-Editor gibt es nur
 * einen Hinweis; das Speichern meldet über `baseVersion` den Konflikt.
 * Eigene Speicherungen erzeugen ebenfalls Ereignisse: Sie tragen höchstens
 * die zuletzt gespeicherte Version bzw. kommen an, während die Speicherung
 * noch läuft (Antwort noch nicht da).
 */
export function useDiagramRemoteChange(diagramId: string, enabled: boolean, savedVersion: () => number, saving: () => boolean): DiagramRemote | null {
  const [remote, setRemote] = useState<DiagramRemote | null>(null);
  useRealtime("diagram.updated", (d) => {
    if (!enabled || d.diagramId !== diagramId) return;
    const base = savedVersion();
    if (d.version <= base) return;
    if (saving() && d.version === base + 1) return;
    setRemote((r) => (r?.kind === "deleted" ? r : { kind: "updated", version: Math.max(d.version, r?.kind === "updated" ? r.version : 0) }));
  });
  useRealtime("diagram.moved", (d) => {
    if (enabled && d.diagramId === diagramId) setRemote((r) => (r?.kind === "deleted" ? r : { kind: "moved" }));
  });
  useRealtime("diagram.deleted", (d) => {
    if (enabled && d.diagramId === diagramId) setRemote({ kind: "deleted" });
  });
  return remote;
}

/** Hinweis „wurde inzwischen geändert“ mit „Neu laden“. */
export function DiagramRemoteNotice({ remote, onReload }: { remote: DiagramRemote | null; onReload: () => void }) {
  const status = useRealtimeStatus();
  // Unsichtbare Markierung des Verbindungsstatus (Tests, Fehlersuche).
  const marker = <span hidden data-testid="realtime-status" data-status={status} />;
  if (!remote) return marker;
  return (
    <>
    {marker}
    <div role="status" className="flex flex-col gap-2 rounded-md border border-accent-500 bg-accent-50 p-3 text-sm" data-testid="diagram-changed-remote">
      <p>
        {remote.kind === "deleted"
          ? "Diese Grafik wurde inzwischen gelöscht. Dein Stand ist nur noch hier vorhanden — exportiere ihn, wenn du ihn behalten willst."
          : remote.kind === "moved"
            ? "Diese Grafik wurde inzwischen verschoben."
            : `Diese Grafik wurde inzwischen anderswo geändert (Version ${remote.version}). Dein Stand bleibt hier erhalten — beim Speichern wird der Konflikt gemeldet, nichts wird überschrieben.`}
      </p>
      {remote.kind !== "deleted" && (
        <div>
          <button type="button" className="btn" onClick={onReload}>
            Neu laden (verwirft ungespeicherte Änderungen)
          </button>
        </div>
      )}
    </div>
    </>
  );
}
