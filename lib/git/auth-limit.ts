/**
 * Begrenzung fehlgeschlagener Anmeldungen am Git-Zugang (falscher API-Key).
 *
 * Bewusst einfach und im Speicher des Server-Prozesses: je Client-Adresse
 * höchstens `maxFailures` Fehlversuche in `windowMs`, danach Sperre für
 * `blockMs` (HTTP 429). Grenzen dieser Lösung:
 * - gilt je Prozess und vergisst alles beim Neustart (ein Server-Prozess je
 *   Stack — genügt hier);
 * - hinter einem Reverse-Proxy ist die Adresse die des Proxys, solange
 *   `GIT_TRUST_PROXY` nicht gesetzt ist; dann teilen sich alle Clients einen
 *   Zähler (wer falsche Keys schickt, sperrt kurz auch andere aus). Mit
 *   `GIT_TRUST_PROXY=1` zählt die erste Adresse aus `X-Forwarded-For` — nur
 *   setzen, wenn der Proxy diesen Kopf zuverlässig selbst setzt.
 * API-Keys sind 256 Bit zufällig; die Sperre schützt vor allem die
 * Datenbank vor Ratefluten, nicht die Keys selbst.
 */
import type { IncomingMessage } from "node:http";

export type LimiterOptions = { maxFailures: number; windowMs: number; blockMs: number; maxEntries: number };

export const DEFAULT_LIMITS: LimiterOptions = { maxFailures: 10, windowMs: 10 * 60_000, blockMs: 10 * 60_000, maxEntries: 10_000 };

type Entry = { failures: number; first: number; blockedUntil: number };

export class FailureLimiter {
  private entries = new Map<string, Entry>();
  constructor(private readonly opts: LimiterOptions = DEFAULT_LIMITS) {}

  /** Restliche Sperrzeit in ms (0 = nicht gesperrt). */
  blockedFor(key: string, now = Date.now()): number {
    const e = this.entries.get(key);
    return e && e.blockedUntil > now ? e.blockedUntil - now : 0;
  }

  fail(key: string, now = Date.now()): void {
    let e = this.entries.get(key);
    if (!e || now - e.first > this.opts.windowMs) {
      e = { failures: 0, first: now, blockedUntil: 0 };
      this.entries.set(key, e);
    }
    e.failures++;
    if (e.failures >= this.opts.maxFailures) e.blockedUntil = now + this.opts.blockMs;
    if (this.entries.size > this.opts.maxEntries) this.prune(now);
  }

  succeed(key: string): void {
    this.entries.delete(key);
  }

  private prune(now: number) {
    for (const [k, e] of this.entries) {
      if (e.blockedUntil <= now && now - e.first > this.opts.windowMs) this.entries.delete(k);
    }
    // Immer noch zu viele (Flut verschiedener Adressen): älteste verwerfen.
    if (this.entries.size > this.opts.maxEntries) {
      const drop = this.entries.size - this.opts.maxEntries;
      let i = 0;
      for (const k of this.entries.keys()) {
        if (i++ >= drop) break;
        this.entries.delete(k);
      }
    }
  }
}

export function clientAddress(req: IncomingMessage, env: NodeJS.ProcessEnv = process.env): string {
  if (env.GIT_TRUST_PROXY === "1") {
    const fwd = req.headers["x-forwarded-for"];
    const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.socket.remoteAddress ?? "unbekannt";
}
