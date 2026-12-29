/**
 * Gemeinsamer Ablauf der Hintergrund-Aufträge von Stufe 2 (Termine/Aufgaben
 * vorschlagen, Bilder lesen) — gleiche Regeln wie die Kurzfassung
 * (summary.ts):
 *
 *  - Endpunkt NUR über `effectiveLlm` am Ort der Quelle; ist die Funktion
 *    dort aus, passiert nichts.
 *  - Endpunkt gerade nicht erreichbar → `JobDeferredError` (der Job wartet
 *    ohne Versuch und läuft nach, availability.ts).
 *  - UNMITTELBAR vor dem Senden den Ort erneut prüfen: Inhalte gehen nur an
 *    den Endpunkt, der JETZT dort wirkt (Datenschutz-Zusage).
 *  - Fehler auf Ebene des Endpunkts → Backoff und zurückstellen; Fehler der
 *    einzelnen Anfrage → Meldung, kein neuer Versuch derselben Fassung.
 */
import type { LlmEndpoint } from "@/lib/generated/prisma/client";

import { JobDeferredError } from "@/lib/jobs/queue";
import { prisma } from "@/lib/prisma";

import { DEFER_REASON_UNAVAILABLE, markEndpointFailure, markEndpointOk, recordUsage, release, tryAcquire, unavailableUntil, type UsageFeature } from "./availability";
import { createLlmClient, stoppedAtLimit, type LlmClientDeps, type LlmRequest } from "./client";
import { targetOf } from "./endpoints";
import { LlmError } from "./errors";
import { effectiveLlm, type Place } from "./placement";
import { endpointFor, type LlmFeature } from "./rules";

const jitter = () => Math.floor(Math.random() * 15_000);

/**
 * Wirksamer Endpunkt für die Funktion am Ort — oder null. Wirft
 * `JobDeferredError`, solange er als nicht erreichbar gilt.
 */
export async function endpointForJob(place: Place, feature: LlmFeature, now = new Date()): Promise<LlmEndpoint | null> {
  const ep = endpointFor(await effectiveLlm(place), feature);
  if (!ep) return null;
  const endpoint = await prisma.llmEndpoint.findUnique({ where: { id: ep.id } });
  if (!endpoint) return null;
  const until = unavailableUntil(endpoint, now);
  if (until) throw new JobDeferredError(new Date(until.getTime() + jitter()), DEFER_REASON_UNAVAILABLE);
  return endpoint;
}

/** `cutOff`: Das Modell hörte an seiner Längengrenze auf, der Text ist unvollständig. */
export type SendResult = { kind: "ok"; text: string; cutOff: boolean } | { kind: "moved" } | { kind: "failed"; message: string };

/**
 * Eine Anfrage an `endpoint` für den Inhalt an `place` — nur, wenn dort
 * unmittelbar vorher noch genau dieser Endpunkt mit der Funktion wirkt.
 * `currentPlace` liefert den Ort frisch aus der Datenbank (null = Quelle weg).
 */
export async function sendForPlace(opts: {
  endpoint: LlmEndpoint;
  feature: LlmFeature;
  usage: UsageFeature;
  currentPlace: () => Promise<Place | null>;
  request: LlmRequest;
  deps?: LlmClientDeps;
}): Promise<SendResult> {
  const { endpoint } = opts;
  if (!tryAcquire(endpoint.id, endpoint.maxConcurrent)) throw new JobDeferredError(new Date(Date.now() + 20_000), "LLM-Endpunkt ausgelastet");
  try {
    const place = await opts.currentPlace();
    if (!place) return { kind: "moved" };
    const now = endpointFor(await effectiveLlm(place), opts.feature);
    if (!now || now.id !== endpoint.id) return { kind: "moved" };
    const client = createLlmClient(targetOf(endpoint), opts.deps);
    try {
      const res = await client.complete(opts.request);
      await recordUsage(endpoint.id, opts.usage, res.usage);
      await markEndpointOk(endpoint.id);
      return { kind: "ok", text: res.text, cutOff: stoppedAtLimit(res.stopReason) };
    } catch (err) {
      const e = err instanceof LlmError ? err : new LlmError("invalid");
      if (e.kind === "aborted") throw e;
      await recordUsage(endpoint.id, opts.usage, null);
      if (e.endpointLevel) {
        const next = await markEndpointFailure(endpoint.id, e);
        throw new JobDeferredError(new Date(next.getTime() + jitter()), `${DEFER_REASON_UNAVAILABLE} (${e.kind})`);
      }
      return { kind: "failed", message: e.message.slice(0, 500) };
    }
  } finally {
    release(endpoint.id);
  }
}
