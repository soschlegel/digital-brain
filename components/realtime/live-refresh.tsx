"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import type { RealtimeEventType } from "@/lib/realtime/events";

import { ownChangeOutcome } from "./own-changes";
import { useRealtime, useRealtimeConnect, useRealtimeStatus } from "./realtime-provider";

/** Felder, unter denen Ereignisse ihre Inhalts-Id tragen. */
const ID_FIELDS = ["noteId", "fileId", "repoId", "diagramId", "bookmarkId"] as const;

/**
 * Lädt die Server-Komponenten der Seite neu (entprelltes `router.refresh()`),
 * wenn ein passendes Echtzeit-Ereignis eintrifft — z. B. eine neue Notiz an
 * diesem Ort oder ein Push in dieses Repo. Der Server stellt Ereignisse nur
 * zu, wenn der Nutzer dort lesen darf; hier wird nur noch eingegrenzt, ob
 * das Ereignis diese Seite betrifft:
 *  - `ids`: Ereignis trägt eine dieser Ids (Detailseiten),
 *  - sonst `projectId` (+ `topicId`; `null` = direkt am Projekt): Ort passt
 *    (Listen),
 *  - ohne beides: jedes Ereignis der genannten Typen (Übersicht).
 * `linkedTo` gilt neben `ids`: `task.linked` zählt nur für dieses Ziel
 * (lib/tasks/events.ts), alle anderen Typen wie oben.
 * Ereignisse eigener Änderungen (own-changes.ts) laden nicht noch einmal: Die
 * Antwort der Server Action hat die neue Seite schon gebracht.
 * Nach einem Wiederverbinden wird ebenfalls neu geladen (verpasste
 * Ereignisse). Formulareingaben in Client-Komponenten bleiben erhalten,
 * weil `router.refresh()` nur die Server-Daten neu holt.
 */
export function LiveRefresh({
  types,
  ids,
  projectId,
  topicId,
  linkedTo,
  delayMs = 400,
}: {
  types: RealtimeEventType[];
  ids?: string[];
  projectId?: string;
  topicId?: string | null;
  linkedTo?: { projectId: string; topicId: string | null };
  delayMs?: number;
}) {
  const router = useRouter();
  const status = useRealtimeStatus();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const mounted = useRef(false);

  const schedule = () => {
    if (!mounted.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => router.refresh(), delayMs);
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);

  const onEvent = (changeId: string | undefined) => {
    const own = ownChangeOutcome(changeId);
    if (!own) return schedule();
    void own.then((applied) => {
      if (!applied) schedule();
    });
  };

  useRealtime<RealtimeEventType>("*", (raw, event) => {
    if (!types.includes(event.type)) return;
    const data = raw as unknown as Record<string, unknown>;
    if (event.type === "task.linked") {
      if (linkedTo && data.targetProjectId === linkedTo.projectId && data.targetTopicId === linkedTo.topicId) onEvent(event.changeId);
      return;
    }
    if (ids && ids.length > 0) {
      if (ID_FIELDS.some((f) => typeof data[f] === "string" && ids.includes(data[f] as string))) onEvent(event.changeId);
      return;
    }
    if (projectId !== undefined) {
      if (data.projectId !== projectId) return;
      if (topicId !== undefined && (typeof data.topicId === "string" ? data.topicId : null) !== topicId) return;
    }
    onEvent(event.changeId);
  });
  useRealtimeConnect(({ initial }) => {
    if (!initial) schedule();
  });
  // Unsichtbare Markierung (Status für Tests und Fehlersuche).
  return <span hidden data-testid="realtime-status" data-status={status} />;
}
