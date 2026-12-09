/**
 * Welcher Weg transkribiert? Reine Regel (tests/transcription/pure.test.ts).
 *
 *  1. Wirkt am Ort ein KI-Endpunkt mit Fähigkeit „Transkription“ und ist die
 *     Funktion dort eingeschaltet, geht die Aufnahme dorthin — sofern der Ort
 *     nicht „nur auf dem Server“ verlangt.
 *  2. Sonst der Server (whisper.cpp), wenn der Admin ihn eingeschaltet hat und
 *     das Modell geladen ist — sofern der Ort nicht „nur Endpunkt“ verlangt.
 *  3. Ist der Endpunkt gerade nicht erreichbar, springt bei „Endpunkt, sonst
 *     Server“ der Server ein; sonst wartet der Auftrag auf den Endpunkt.
 *  4. Sonst „nicht eingerichtet“ mit einer Erklärung, was fehlt.
 *
 * Datenschutz: Die Aufnahme geht nur an den Endpunkt, der am Ort wirkt
 * (lib/llm/placement.ts) — nie an einen anderen.
 */
import type { TranscriptionMode } from "@/lib/generated/prisma/client";

export type WayEndpoint = { id: string; name: string; location: "LOCAL" | "EXTERNAL"; available: boolean };
export type WayLocal = { ready: boolean; reason: string | null };

export type WayDecision =
  | { way: "endpoint"; endpoint: WayEndpoint }
  | { way: "local" }
  | { way: "wait"; endpoint: WayEndpoint }
  | { way: "none"; reason: string };

export const MODE_LABEL: Record<TranscriptionMode, string> = {
  ENDPOINT_THEN_LOCAL: "KI-Endpunkt, sonst auf diesem Server",
  ENDPOINT_ONLY: "Nur über den KI-Endpunkt",
  LOCAL_ONLY: "Nur auf diesem Server",
};

export const TRANSCRIPTION_MODES: readonly TranscriptionMode[] = ["ENDPOINT_THEN_LOCAL", "ENDPOINT_ONLY", "LOCAL_ONLY"];

const NO_ENDPOINT = "Für diesen Ort ist kein KI-Endpunkt mit Transkription eingeschaltet (KI-Auswertung des Projekts bzw. Topics).";

export function chooseWay(mode: TranscriptionMode, endpoint: WayEndpoint | null, local: WayLocal): WayDecision {
  const useEndpoint = mode !== "LOCAL_ONLY" ? endpoint : null;
  const localOk = mode !== "ENDPOINT_ONLY" && local.ready;
  if (useEndpoint?.available) return { way: "endpoint", endpoint: useEndpoint };
  if (useEndpoint && !useEndpoint.available) return localOk ? { way: "local" } : { way: "wait", endpoint: useEndpoint };
  if (localOk) return { way: "local" };
  if (mode === "ENDPOINT_ONLY") return { way: "none", reason: NO_ENDPOINT };
  if (mode === "LOCAL_ONLY") return { way: "none", reason: local.reason ?? "Transkription auf diesem Server ist nicht eingerichtet." };
  return { way: "none", reason: `${NO_ENDPOINT} ${local.reason ?? ""}`.trim() };
}

/** Ist an einem Ort überhaupt ein Weg eingerichtet (Erreichbarkeit egal)? Für den Knopf „Transkribieren“. */
export function setupProblem(mode: TranscriptionMode, endpoint: WayEndpoint | null, local: WayLocal): string | null {
  const d = chooseWay(mode, endpoint ? { ...endpoint, available: true } : null, local);
  return d.way === "none" ? d.reason : null;
}
