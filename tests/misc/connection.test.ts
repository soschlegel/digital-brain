import { redirect } from "next/navigation";
import { afterEach, describe, expect, it, vi } from "vitest";

import { actionFailure, guardFormAction, MAYBE_ADDED, serverReachable } from "@/components/connection";
import { ownChangeOutcome } from "@/components/realtime/own-changes";
import { ownFormAction } from "@/components/realtime/own-form-action";
import type { ActionState } from "@/lib/action";

const start: ActionState = { ok: false };

afterEach(() => vi.unstubAllGlobals());

describe("Meldung zu einer geworfenen Server Action", () => {
  it("Netz weg oder Antwort abgerissen: keine Verbindung", () => {
    expect(actionFailure(new TypeError("Failed to fetch"))).toBe("Keine Verbindung – nicht gespeichert. Bitte erneut versuchen.");
    expect(actionFailure(new TypeError("Failed to fetch"), MAYBE_ADDED)).toContain("wahrscheinlich nicht gespeichert. Bitte kurz in der Liste nachsehen");
  });

  it("Fehler mit Kennung kommt vom Server, nicht von der Verbindung", () => {
    expect(actionFailure(Object.assign(new Error("x"), { digest: "123456" }))).toMatch(/^Fehler auf dem Server – nicht gespeichert/);
  });

  it("Umleitungen von Next.js fliegen weiter", () => {
    let thrown: unknown;
    try {
      redirect("/login");
    } catch (err) {
      thrown = err;
    }
    expect(() => actionFailure(thrown)).toThrow(thrown as Error);
  });
});

describe("Formular-Actions", () => {
  it("auf dem Server bleibt es die Server Action selbst (Formular ohne JavaScript)", () => {
    const action = async () => start;
    expect(guardFormAction(action)).toBe(action);
    expect(ownFormAction(action)).toBe(action);
  });

  it("im Browser wird ein Abbruch zum Zustand mit Meldung, neuer Folgenummer und ohne Erfolg", async () => {
    vi.stubGlobal("window", {});
    const run = guardFormAction(async (): Promise<ActionState> => Promise.reject(new TypeError("weg")), { result: "nicht ausgeführt" });
    const res = await run({ ok: true, message: "alt", seq: 1 }, new FormData());
    expect(res).toMatchObject({ ok: false, error: "Keine Verbindung – nicht ausgeführt. Bitte erneut versuchen." });
    expect(res.seq).toBeGreaterThan(1);
    expect(res).not.toHaveProperty("message");
  });

  it("die Kennung reist als Feld mit; nach einem Abbruch zählt das eigene Ereignis doch", async () => {
    vi.stubGlobal("window", {});
    const seen: string[] = [];
    const ok = ownFormAction(async (_s: ActionState, form) => (seen.push(String(form.get("changeId"))), { ok: true }));
    const lost = ownFormAction(async (_s: ActionState, form): Promise<ActionState> => (seen.push(String(form.get("changeId"))), Promise.reject(new TypeError("weg"))));
    const form = new FormData();
    form.set("text", "Milch");
    expect((await ok(start, form)).ok).toBe(true);
    expect((await lost(start, form)).ok).toBe(false);
    expect(form.get("text")).toBe("Milch");
    expect(seen[0]).not.toBe(seen[1]);
    await expect(ownChangeOutcome(seen[0])).resolves.toBe(true);
    await expect(ownChangeOutcome(seen[1])).resolves.toBe(false);
  });
});

it("serverReachable: nur eine gute Antwort zählt", async () => {
  vi.stubGlobal("fetch", async () => new Response("{}", { status: 200 }));
  expect(await serverReachable()).toBe(true);
  vi.stubGlobal("fetch", async () => new Response("", { status: 502 }));
  expect(await serverReachable()).toBe(false);
  vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("weg")));
  expect(await serverReachable()).toBe(false);
});
