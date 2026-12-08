/**
 * Erreichbarkeit, Gleichzeitigkeit und Verbrauch je Endpunkt.
 *
 * Der Rechner mit dem lokalen LLM ist oft aus. Damit dann kein
 * Fehlschlag-Sturm entsteht, merkt sich der Endpunkt Fehlschläge in Folge
 * und einen Zeitpunkt `retryAfter` (Backoff 30 s · 2^(n−1), höchstens
 * 30 min). Hintergrund-Jobs fragen vorher hier und warten bis dahin, ohne
 * den Endpunkt anzufragen; der erste Job danach ist der nächste Versuch.
 * Vom Nutzer ausgelöste Anfragen (Antwort in der Suche) versuchen es immer
 * — klappt es, ist der Endpunkt sofort wieder frei und wartende Jobs laufen.
 */
import { publish } from "@/lib/realtime/events";
import { prisma } from "@/lib/prisma";

import type { LlmError } from "./errors";
import type { LlmUsageInfo } from "./client";

export const BACKOFF_BASE_MS = 30_000;
export const BACKOFF_MAX_MS = 30 * 60_000;

/** Wartezeit nach `failures` Fehlschlägen in Folge (rein, getestet). */
export function backoffMs(failures: number, retryAfterHintMs: number | null = null): number {
  const base = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, failures - 1));
  return Math.min(BACKOFF_MAX_MS, Math.max(base, retryAfterHintMs ?? 0));
}

/** Text, an dem wartende Jobs erkennbar sind (lib/jobs: lastError „Zurückgestellt: …“). */
export const DEFER_REASON_UNAVAILABLE = "LLM-Endpunkt nicht verfügbar";

/** Fehlschlag auf Ebene des Endpunkts vermerken; liefert den neuen Wartezeitpunkt. */
export async function markEndpointFailure(endpointId: string, err: LlmError, now = new Date()): Promise<Date> {
  const ep = await prisma.llmEndpoint.update({
    where: { id: endpointId },
    data: { failureCount: { increment: 1 }, lastErrorAt: now, lastError: err.message.slice(0, 500) },
    select: { failureCount: true },
  });
  const until = new Date(now.getTime() + backoffMs(ep.failureCount, err.retryAfterMs));
  await prisma.llmEndpoint.update({ where: { id: endpointId }, data: { retryAfter: until } });
  return until;
}

/** Erfolg: Backoff zurücksetzen; nach einer Störung wartende Jobs sofort laufen lassen. */
export async function markEndpointOk(endpointId: string, now = new Date()): Promise<void> {
  const before = await prisma.llmEndpoint.findUnique({ where: { id: endpointId }, select: { failureCount: true } });
  await prisma.llmEndpoint.update({ where: { id: endpointId }, data: { failureCount: 0, retryAfter: null, lastOkAt: now } });
  if (before && before.failureCount > 0) {
    // Nur Jobs, die wegen Nichterreichbarkeit warten — entprellte bleiben, wie sie sind.
    const pulled = await prisma.job.updateMany({
      where: { type: { in: ["llm.summary", "transcription.run"] }, status: "PENDING", runAt: { gt: now }, lastError: { contains: DEFER_REASON_UNAVAILABLE } },
      data: { runAt: now },
    });
    if (pulled.count > 0) {
      await publish("job.enqueued", { jobType: "llm.summary" }).catch(() => undefined);
      await publish("job.enqueued", { jobType: "transcription.run" }).catch(() => undefined);
    }
  }
}

/** Gilt der Endpunkt gerade als nicht erreichbar? Dann bis wann. */
export function unavailableUntil(ep: { retryAfter: Date | null }, now = new Date()): Date | null {
  return ep.retryAfter && ep.retryAfter > now ? ep.retryAfter : null;
}

// ---------------------------------------------------------------------------
// Gleichzeitige Anfragen je Endpunkt (je Prozess: Web und Worker getrennt)
// ---------------------------------------------------------------------------

const active = new Map<string, number>();

/** Platz belegen; false = alle Plätze belegt. Immer mit `release` freigeben. */
export function tryAcquire(endpointId: string, max: number): boolean {
  const n = active.get(endpointId) ?? 0;
  if (n >= Math.max(1, max)) return false;
  active.set(endpointId, n + 1);
  return true;
}

export function release(endpointId: string): void {
  const n = (active.get(endpointId) ?? 1) - 1;
  if (n <= 0) active.delete(endpointId);
  else active.set(endpointId, n);
}

// ---------------------------------------------------------------------------
// Verbrauch
// ---------------------------------------------------------------------------

export type UsageFeature = "answer" | "summary" | "transcribe" | "test";

function utcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** Zählt eine Anfrage (mit Token-Zahlen) bzw. einen Fehler — fehlertolerant. */
export async function recordUsage(endpointId: string, feature: UsageFeature, usage: LlmUsageInfo | null, now = new Date()): Promise<void> {
  const day = utcDay(now);
  const inc = {
    requests: { increment: 1 },
    errors: { increment: usage ? 0 : 1 },
    inputTokens: { increment: usage?.inputTokens ?? 0 },
    outputTokens: { increment: usage?.outputTokens ?? 0 },
  };
  await prisma.llmUsage
    .upsert({
      where: { endpointId_day_feature: { endpointId, day, feature } },
      create: { endpointId, day, feature, requests: 1, errors: usage ? 0 : 1, inputTokens: usage?.inputTokens ?? 0, outputTokens: usage?.outputTokens ?? 0 },
      update: inc,
    })
    .catch((err) => console.error("[llm] Verbrauch nicht gespeichert:", err instanceof Error ? err.message : err));
}

export type UsageSummary = { requests: number; errors: number; inputTokens: number; outputTokens: number };

/** Verbrauch je Endpunkt: heute und die letzten 30 Tage (UTC). */
export async function usageByEndpoint(now = new Date()): Promise<Map<string, { today: UsageSummary; last30: UsageSummary }>> {
  const today = utcDay(now);
  const from = new Date(today.getTime() - 29 * 86_400_000);
  const rows = await prisma.llmUsage.findMany({ where: { day: { gte: from } } });
  const out = new Map<string, { today: UsageSummary; last30: UsageSummary }>();
  const zero = (): UsageSummary => ({ requests: 0, errors: 0, inputTokens: 0, outputTokens: 0 });
  for (const r of rows) {
    const e = out.get(r.endpointId) ?? { today: zero(), last30: zero() };
    for (const target of r.day.getTime() === today.getTime() ? [e.today, e.last30] : [e.last30]) {
      target.requests += r.requests;
      target.errors += r.errors;
      target.inputTokens += r.inputTokens;
      target.outputTokens += r.outputTokens;
    }
    out.set(r.endpointId, e);
  }
  return out;
}
