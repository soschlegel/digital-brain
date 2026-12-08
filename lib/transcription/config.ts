/**
 * Einstellungen der Transkription aus der Umgebung (alle optional, leer
 * oder ungültig = Standard; docs/betrieb/variablen.md).
 */
import { availableParallelism } from "node:os";

import { positiveIntFromEnv, positiveNumberFromEnv } from "@/lib/env-number";

type Env = Record<string, string | undefined>;

/** Längste Aufnahme in Stunden (TRANSCRIPTION_MAX_HOURS, Standard 4). */
export function maxDurationSeconds(env: Env = process.env): number {
  return positiveNumberFromEnv(env.TRANSCRIPTION_MAX_HOURS, 4) * 3600;
}

/** Threads für whisper.cpp und ffmpeg (TRANSCRIPTION_THREADS, Standard: halbe Kernzahl). */
export function transcriptionThreads(env: Env = process.env): number {
  return positiveIntFromEnv(env.TRANSCRIPTION_THREADS, Math.max(1, Math.floor(availableParallelism() / 2)));
}

/**
 * Zeitlimit der lokalen Transkription: Dauer der Aufnahme mal
 * TRANSCRIPTION_TIMEOUT_FACTOR (Standard 6), mindestens 10 Minuten. Ein
 * langsames Modell auf schwacher CPU braucht leicht ein Mehrfaches der
 * Echtzeit; das Limit fängt nur Hänger ab.
 */
export function localTimeoutMs(durationSeconds: number, env: Env = process.env): number {
  const factor = positiveNumberFromEnv(env.TRANSCRIPTION_TIMEOUT_FACTOR, 6);
  // Untergrenze einstellbar (TRANSCRIPTION_MIN_TIMEOUT_SECONDS, Standard 600) — Tests setzen sie klein.
  const min = positiveNumberFromEnv(env.TRANSCRIPTION_MIN_TIMEOUT_SECONDS, 600) * 1000;
  return Math.max(min, Math.ceil(durationSeconds * factor * 1000));
}

/** Zeitlimit für ffmpeg (Tonspur umwandeln): großzügig, mindestens 5 Minuten. */
export function ffmpegTimeoutMs(durationSeconds: number): number {
  return Math.max(5 * 60_000, Math.ceil(durationSeconds * 0.5 * 1000));
}

/** Offene (wartende/laufende) Transkriptionen je Instanz (TRANSCRIPTION_QUEUE_MAX, Standard 50). */
export function queueLimit(env: Env = process.env): number {
  return positiveIntFromEnv(env.TRANSCRIPTION_QUEUE_MAX, 50);
}

/** Wie viele Transkriptionen der Worker gleichzeitig bearbeitet (eigene Bahn; TRANSCRIPTION_CONCURRENCY, Standard 1). */
export function transcriptionConcurrency(env: Env = process.env): number {
  return positiveIntFromEnv(env.TRANSCRIPTION_CONCURRENCY, 1);
}
