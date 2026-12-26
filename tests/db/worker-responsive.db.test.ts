/**
 * Issue #60: Während der Worker ein großes PDF indexiert, kommen andere
 * Jobs weiter binnen weniger Sekunden dran. Echte Bedingungen: echtes PDF
 * aus makePdf, Auszug und Einbetten in den Rechen-Threads, echtes Modell
 * (nur wenn lokal im Cache — sonst übersprungen), echte Warteschlange.
 *
 * Gemessen wird je Probe die Zeit vom Einstellen eines `system.noop`-Jobs
 * bis zu seinem Abschluss — genau das, was Spiegel, Link-Abruf oder
 * Erinnerungen in dieser Zeit erleben. Dazu je Probe die längste Blockade
 * der Ereignisschleife: Die Wartezeit hängt an Prozessor, Platte und
 * Datenbank des Rechners (eine einzelne Probe kann unter Fremdlast Sekunden
 * brauchen), die Blockade zeigt, ob der Worker selbst im Weg steht. Rechnet
 * man das Einbetten zum Vergleich im eigenen Thread, liegt sie mit und ohne
 * Last im Median ab 75 ms, im Rechen-Thread bei 10 ms.
 */
import { existsSync } from "node:fs";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { computeThreadScript, configureComputeThreads } from "@/lib/compute/host";
import { createFile } from "@/lib/content/files";
import { enqueue } from "@/lib/jobs/queue";
import { prisma } from "@/lib/prisma";
import { ragHandlers } from "@/worker/handlers/rag";
import { startWorker } from "@/worker/runner";

import { makePdf } from "../support/fixtures";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const cache = process.env.TRANSFORMERS_CACHE_DIR;
const hasModel = !!cache && existsSync(path.join(cache, "Xenova", "multilingual-e5-small"));

describe.skipIf(!hasTestDb || !hasModel)("Worker bleibt ansprechbar (Issue #60)", () => {
  beforeAll(async () => {
    configureComputeThreads({ script: computeThreadScript(new URL("../../worker/index.ts", import.meta.url).href) });
    await prisma.job.deleteMany({});
  });
  afterAll(async () => {
    configureComputeThreads(null);
    await prisma.job.deleteMany({});
  });

  it("andere Jobs laufen binnen Sekunden, während ein großes PDF indexiert wird", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const line = "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt.";
    // 150 Seiten ≈ 0,6 Mio. Zeichen ≈ 295 Abschnitte zum Einbetten: deutlich
    // länger als die Proben dauern, ohne den Gesamtlauf unnötig aufzuhalten.
    const pdf = makePdf(Array.from({ length: 150 }, (_, i) => [`Seite ${i + 1}`, ...Array.from({ length: 45 }, () => line)]));
    const file = await createFile(actor, { projectId: project.id, name: "gross.pdf", content: pdf });

    const worker = startWorker({
      handlers: { "rag.index": ragHandlers["rag.index"], "system.noop": async () => undefined },
      concurrency: 2,
      pollMs: 250,
      log: () => undefined,
    });
    let lag = 0;
    let lastTick = performance.now();
    const tick = () => {
      const now = performance.now();
      lag = Math.max(lag, now - lastTick - 10);
      lastTick = now;
    };
    const ticker = setInterval(tick, 10);
    try {
      // Warten, bis die Indexierung läuft.
      const t0 = Date.now();
      while ((await prisma.job.count({ where: { type: "rag.index", status: "RUNNING" } })) === 0) {
        if (Date.now() - t0 > 20_000) throw new Error("Index-Job startet nicht.");
        await new Promise((r) => setTimeout(r, 100));
      }
      const latencies: number[] = [];
      const lags: number[] = [];
      while ((await prisma.job.count({ where: { type: "rag.index", status: { in: ["PENDING", "RUNNING"] } } })) > 0 && latencies.length < 30) {
        const started = Date.now();
        lag = 0;
        const { id } = await enqueue("system.noop", { note: "Probe" });
        for (;;) {
          const row = await prisma.job.findUniqueOrThrow({ where: { id } });
          if (row.status === "DONE") break;
          if (Date.now() - started > 30_000) throw new Error("Probe-Job hängt.");
          await new Promise((r) => setTimeout(r, 50));
        }
        latencies.push(Date.now() - started);
        tick();
        lags.push(lag);
        await new Promise((r) => setTimeout(r, 500));
      }
      const status = await prisma.indexStatus.findUnique({ where: { sourceType_sourceId: { sourceType: "FILE", sourceId: file.id } } });
      const quantile = (values: number[], q: number) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * q)];
      const summary = `Proben während der Indexierung: ${latencies.length}, Wartezeit Median ${quantile(latencies, 0.5)} ms, 90 % unter ${quantile(latencies, 0.9)} ms, längste ${Math.max(...latencies)} ms; Blockade Median ${quantile(lags, 0.5).toFixed(0)} ms, längste ${Math.max(...lags).toFixed(0)} ms`;
      console.log(summary);
      expect(latencies.length).toBeGreaterThan(3);
      // Neun von zehn Proben, nicht alle: ein Aussetzer des Rechners zählt nicht.
      expect(quantile(latencies, 0.9), summary).toBeLessThan(3000);
      expect(quantile(lags, 0.5), summary).toBeLessThan(30);
      // Die Indexierung selbst kommt durch.
      for (let i = 0; i < 800 && status?.state !== "INDEXED"; i++) {
        const s = await prisma.indexStatus.findUnique({ where: { sourceType_sourceId: { sourceType: "FILE", sourceId: file.id } } });
        if (s?.state === "INDEXED") break;
        await new Promise((r) => setTimeout(r, 250));
      }
      const done = await prisma.indexStatus.findUnique({ where: { sourceType_sourceId: { sourceType: "FILE", sourceId: file.id } } });
      expect(done?.state).toBe("INDEXED");
      expect(done?.chunkCount).toBeGreaterThan(250);
    } finally {
      clearInterval(ticker);
      await worker.stop();
    }
  }, 300_000);
});
