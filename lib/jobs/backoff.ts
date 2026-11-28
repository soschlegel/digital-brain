/** Wartezeit vor dem nächsten Versuch: exponentiell, gedeckelt. Rein. */
export const BACKOFF_BASE_MS = 10_000;
export const BACKOFF_MAX_MS = 60 * 60_000;

/** `attempt` = Zahl der bisher gescheiterten Versuche (ab 1). */
export function backoffMs(attempt: number, base = BACKOFF_BASE_MS, max = BACKOFF_MAX_MS): number {
  const n = Math.max(1, Math.floor(attempt));
  return Math.min(max, base * 2 ** (n - 1));
}

/** Nach einem Fehler: endgültig gescheitert oder später erneut? */
export function nextStateAfterFailure(
  job: { attempts: number; maxAttempts: number },
  now: Date,
): { status: "FAILED"; runAt: null } | { status: "PENDING"; runAt: Date } {
  if (job.attempts >= job.maxAttempts) return { status: "FAILED", runAt: null };
  return { status: "PENDING", runAt: new Date(now.getTime() + backoffMs(job.attempts)) };
}
