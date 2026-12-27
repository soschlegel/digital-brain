/**
 * Geänderte `.env` bei laufendem Entwicklungsserver (lib/next-env.ts, #144),
 * mit dem echten `@next/env`. Schlägt nach einem Next-Update etwas fehl, den
 * Ablauf von Hand prüfen: `npm run dev`, `.env` ändern, `/login` aufrufen.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

import nextEnv from "@next/env";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { trackNextEnv } from "@/lib/next-env";

const silent = { info: () => undefined, error: () => undefined };

describe("trackNextEnv", () => {
  const saved = { ...process.env };
  let dir: string;
  const envFile = (value: string) => writeFile(path.join(dir, ".env"), `NEXT_ENV_PROBE=${value}\n`);
  /** So lädt Next die `.env` nach einer Änderung neu (setup-dev-bundler.js). */
  const reload = () => nextEnv.loadEnvConfig(dir, true, silent, true);

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "next-env-"));
    await envFile("eins");
    // Wie lib/load-env.ts: erstes Laden, vor dem Start von Next.
    nextEnv.loadEnvConfig(dir, true, silent);
  });
  afterAll(async () => {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
    await rm(dir, { recursive: true, force: true });
  });

  it("Produktion: rührt die Umgebung nicht an", () => {
    const before = { ...process.env };
    const keep = trackNextEnv(false);
    process.env.NEXT_START_PROBE = "1";
    keep();
    // Auch der Stand, auf den Next zurücksetzen würde, bleibt, wie er ist.
    expect(nextEnv.initialEnv).toBeDefined();
    expect(nextEnv.initialEnv).not.toHaveProperty("NEXT_START_PROBE");
    delete process.env.NEXT_START_PROBE;
    expect({ ...process.env }).toEqual(before);
  });

  it("ohne Nachtragen verliert das Neuladen, was Next beim Start setzt", () => {
    process.env.NEXT_START_PROBE = "1";
    reload();
    expect(process.env.NEXT_START_PROBE).toBeUndefined();
  });

  it("mit Nachtragen bleibt es, und die neuen Werte der .env gelten", async () => {
    const keep = trackNextEnv(true);
    process.env.NEXT_START_PROBE = "1";
    keep();
    for (const value of ["zwei", "drei"]) {
      await envFile(value);
      reload();
      expect(process.env.NEXT_START_PROBE).toBe("1");
      expect(process.env.NEXT_ENV_PROBE).toBe(value);
    }
  });

  it("Next benutzt dasselbe @next/env wie wir (sonst wirkte das Nachtragen nicht)", () => {
    const own = createRequire(import.meta.url);
    const next = createRequire(own.resolve("next/package.json"));
    expect(next.resolve("@next/env")).toBe(own.resolve("@next/env"));
  });
});
