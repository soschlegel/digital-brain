/**
 * Registry aller Job-Handler. Jeder Bereich pflegt nur seine Datei
 * daneben; diese Datei muss dafür nicht angefasst werden.
 */
import type { JobHandlerMap } from "../types";

import { bookmarkHandlers } from "./bookmarks";
import { captureHandlers } from "./capture";
import { contentHandlers } from "./content";
import { dropHandlers } from "./drops";
import { gitHandlers } from "./git";
import { githubBackupHandlers } from "./github-backup";
import { insightHandlers, ocrLaneHandlers } from "./insights";
import { llmHandlers } from "./llm";
import { maintenanceHandlers } from "./maintenance";
import { ragHandlers } from "./rag";
import { reminderHandlers } from "./reminders";
import { systemHandlers } from "./system";
import { transcriptionHandlers, transcriptionLaneHandlers as transcriptionOnly } from "./transcription";

export function mergeHandlers(...maps: JobHandlerMap[]): JobHandlerMap {
  const out: Record<string, unknown> = {};
  for (const m of maps) {
    for (const [type, fn] of Object.entries(m)) {
      if (out[type]) throw new Error(`Job-Typ doppelt registriert: ${type}`);
      out[type] = fn;
    }
  }
  return out as JobHandlerMap;
}

export const handlers: JobHandlerMap = mergeHandlers(systemHandlers, ragHandlers, gitHandlers, dropHandlers, contentHandlers, maintenanceHandlers, bookmarkHandlers, reminderHandlers, llmHandlers, githubBackupHandlers, transcriptionHandlers, insightHandlers, captureHandlers);

/**
 * Bahnen des Workers: die allgemeine (`handlers`, WORKER_CONCURRENCY) und
 * eine eigene für lange Läufe — Transkriptionen und Texterkennung
 * (TRANSCRIPTION_CONCURRENCY). Jede Bahn holt nur ihre Typen — ein langer
 * Lauf hält keinen Platz der allgemeinen Bahn belegt.
 */
export const transcriptionLaneHandlers: JobHandlerMap = mergeHandlers(transcriptionOnly, ocrLaneHandlers);

export const allHandlerTypes = (): string[] => [...Object.keys(handlers), ...Object.keys(transcriptionLaneHandlers)];
