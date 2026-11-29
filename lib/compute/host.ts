/**
 * Rechenintensives aus der Ereignisschleife des Workers nehmen (Issue #60).
 *
 * Gemessen (scripts/measure-indexing.ts): Beim Indexieren eines großen PDFs
 * blockierte vor allem das Einbetten die Ereignisschleife (je Stapel die
 * ganze Rechenzeit des Modells), dazu der PDF-Auszug. Andere Jobs — Spiegel,
 * Link-Abruf, Erinnerungen — standen so lange still.
 *
 * Deshalb laufen im Worker-Prozess:
 * - **Textauszug aus PDF/DOCX und die Erstauswertung** je Aufruf in einem
 *   frischen Worker-Thread mit Zeitlimit und Speichergrenze
 *   (`resourceLimits`). Ein hängender oder ausufernder Auszug wird beendet
 *   (`terminate`), sein Speicher ist danach sicher frei.
 * - **Einbetten** in EINEM dauerhaften Thread (das Modell lädt einmal).
 *
 * Eingeschaltet wird das nur vom Worker-Prozess selbst
 * (`configureComputeThreads` in worker/index.ts), weil nur er den Pfad des
 * Thread-Skripts kennt: im Produktions-Bündel `dist/compute-thread.js`, in
 * der Entwicklung die TypeScript-Quelle (über tsx). Ohne Konfiguration —
 * Web-Prozess, Tests — läuft alles wie bisher im eigenen Thread.
 */
import { Worker } from "node:worker_threads";

import type { ComputeOps } from "./ops";

export type ThreadFailure = { ok: false; kind: "timeout" | "memory" | "crash" | "aborted"; message: string };
export type ThreadResult<T> = { ok: true; value: T } | ThreadFailure;

type Config = { script: URL; execArgv: string[] };
let config: Config | null = null;

/**
 * Schaltet die Auslagerung ein. `script` zeigt auf `dist/compute-thread.js`
 * bzw. `lib/compute/thread-entry.ts` (dann mit tsx als Lader).
 */
export function configureComputeThreads(opts: { script: URL } | null): void {
  if (!opts) {
    config = null;
    void stopEmbedThread();
    return;
  }
  const isTs = opts.script.pathname.endsWith(".ts");
  config = { script: opts.script, execArgv: isTs ? ["--import", "tsx"] : [] };
}

export function computeThreadsEnabled(): boolean {
  return config !== null;
}

/** Pfad des Thread-Skripts relativ zum Einstiegspunkt (worker/index.ts bzw. dist/worker.js). */
export function computeThreadScript(entryUrl: string): URL {
  return entryUrl.endsWith(".ts") ? new URL("../lib/compute/thread-entry.ts", entryUrl) : new URL("./compute-thread.js", entryUrl);
}

export type RunOptions = {
  /** Zeitlimit; danach wird der Thread beendet. */
  timeoutMs: number;
  /** Obergrenze des JS-Speichers des Threads (MB). */
  maxMemoryMb?: number;
  signal?: AbortSignal;
};

type OpName = keyof ComputeOps;
type OpInput<K extends OpName> = Parameters<ComputeOps[K]>[0];
type OpOutput<K extends OpName> = Awaited<ReturnType<ComputeOps[K]>>;

/**
 * Führt eine Rechenoperation aus — mit Auslagerung in einem eigenen Thread,
 * sonst direkt. Fehler der Operation selbst kommen als Ausnahme zurück;
 * Zeitlimit, Speichergrenze und Absturz als `ok: false`.
 */
export async function runCompute<K extends OpName>(op: K, input: OpInput<K>, opts: RunOptions): Promise<ThreadResult<OpOutput<K>>> {
  opts.signal?.throwIfAborted();
  if (!config) {
    const { computeOps } = await import("./ops");
    const fn = computeOps[op] as (i: OpInput<K>) => Promise<OpOutput<K>>;
    return { ok: true, value: await fn(input) };
  }
  return runInFreshThread(config, op, input, opts);
}

function runInFreshThread<K extends OpName>(cfg: Config, op: K, input: OpInput<K>, opts: RunOptions): Promise<ThreadResult<OpOutput<K>>> {
  return new Promise((resolve, reject) => {
    const maxOld = opts.maxMemoryMb ?? 768;
    const worker = new Worker(cfg.script, {
      execArgv: cfg.execArgv,
      workerData: { mode: "once" },
      resourceLimits: { maxOldGenerationSizeMb: maxOld, maxYoungGenerationSizeMb: Math.min(64, Math.max(16, Math.round(maxOld / 8))) },
      stdout: false,
      stderr: false,
    });
    let settled = false;
    const finish = (r: ThreadResult<OpOutput<K>> | Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      void worker.terminate();
      if (r instanceof Error) reject(r);
      else resolve(r);
    };
    const timer = setTimeout(() => finish({ ok: false, kind: "timeout", message: `Zeitlimit von ${Math.round(opts.timeoutMs / 1000)} s überschritten.` }), opts.timeoutMs);
    timer.unref?.();
    const onAbort = () => finish({ ok: false, kind: "aborted", message: "Abgebrochen." });
    opts.signal?.addEventListener("abort", onAbort, { once: true });

    worker.on("message", (msg: { ok: true; value: OpOutput<K> } | { ok: false; error: { name: string; message: string } }) => {
      if (msg.ok) finish({ ok: true, value: msg.value });
      else {
        const err = new Error(msg.error.message);
        err.name = msg.error.name;
        finish(err);
      }
    });
    worker.on("error", (err: Error & { code?: string }) => {
      if (err.code === "ERR_WORKER_OUT_OF_MEMORY") finish({ ok: false, kind: "memory", message: "Speichergrenze überschritten." });
      else finish({ ok: false, kind: "crash", message: err.message });
    });
    worker.on("exit", (code) => finish({ ok: false, kind: "crash", message: `Thread endete unerwartet (Code ${code}).` }));
    worker.postMessage({ op, input });
  });
}

// ---------------------------------------------------------------------------
// Dauerhafter Thread fürs Einbetten
// ---------------------------------------------------------------------------

type Pending = { resolve: (v: number[][]) => void; reject: (e: Error) => void };
let embedWorker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function failAll(err: Error) {
  for (const p of pending.values()) p.reject(err);
  pending.clear();
}

function getEmbedWorker(cfg: Config): Worker {
  if (embedWorker) return embedWorker;
  const w = new Worker(cfg.script, { execArgv: cfg.execArgv, workerData: { mode: "embed" }, stdout: false, stderr: false });
  // Ein ruhender Einbett-Thread soll den Prozess nicht am Leben halten.
  w.unref();
  w.on("message", (msg: { id: number; ok: true; vectors: number[][] } | { id: number; ok: false; error: string }) => {
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.ok) p.resolve(msg.vectors);
    else p.reject(new Error(msg.error));
  });
  const reset = (err: Error) => {
    if (embedWorker === w) embedWorker = null;
    failAll(err);
  };
  w.on("error", (err) => reset(err));
  w.on("exit", (code) => reset(new Error(`Einbett-Thread beendet (Code ${code}).`)));
  embedWorker = w;
  return w;
}

/**
 * Bettet Texte (mit Präfix) im dauerhaften Thread ein, falls eingeschaltet;
 * sonst null (dann bettet der Aufrufer selbst ein). Ein Abbruch verwirft
 * nur das Ergebnis — der laufende Stapel im Thread endet von selbst.
 */
export function embedInThread(texts: string[], signal?: AbortSignal): Promise<number[][]> | null {
  if (!config) return null;
  const w = getEmbedWorker(config);
  const id = nextId++;
  return new Promise<number[][]>((resolve, reject) => {
    const onAbort = () => {
      pending.delete(id);
      reject(signal?.reason instanceof Error ? signal.reason : new Error("Abgebrochen."));
    };
    if (signal?.aborted) return onAbort();
    signal?.addEventListener("abort", onAbort, { once: true });
    pending.set(id, {
      resolve: (v) => {
        signal?.removeEventListener("abort", onAbort);
        resolve(v);
      },
      reject: (e) => {
        signal?.removeEventListener("abort", onAbort);
        reject(e);
      },
    });
    w.ref();
    w.postMessage({ id, texts });
  }).finally(() => {
    if (pending.size === 0) embedWorker?.unref();
  });
}

export async function stopEmbedThread(): Promise<void> {
  const w = embedWorker;
  embedWorker = null;
  failAll(new Error("Einbett-Thread beendet."));
  await w?.terminate();
}
