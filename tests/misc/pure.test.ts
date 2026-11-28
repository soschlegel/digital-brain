import { describe, expect, it } from "vitest";

import { backoffMs, nextStateAfterFailure } from "@/lib/jobs/backoff";
import { decodeEvent, encodeEvent } from "@/lib/realtime/events";
import { slugify, uniqueSlug } from "@/lib/slug";
import { mergeHandlers } from "@/worker/handlers";

describe("Slugs", () => {
  it("macht aus Namen Kurznamen", () => {
    expect(slugify("Größere Übung für Äpfel")).toBe("groessere-uebung-fuer-aepfel");
    expect(slugify("  Café & Bar!! ")).toBe("cafe-bar");
    expect(slugify("!!!")).toBe("x");
    expect(slugify("a".repeat(100)).length).toBe(60);
  });

  it("findet freie Kurznamen", async () => {
    const taken = new Set(["notizen", "notizen-2"]);
    expect(await uniqueSlug("Notizen", async (s) => taken.has(s))).toBe("notizen-3");
    expect(await uniqueSlug("Neu", async (s) => taken.has(s))).toBe("neu");
  });
});

describe("Backoff", () => {
  it("wächst exponentiell und ist gedeckelt", () => {
    expect(backoffMs(1, 1000, 10_000)).toBe(1000);
    expect(backoffMs(2, 1000, 10_000)).toBe(2000);
    expect(backoffMs(4, 1000, 10_000)).toBe(8000);
    expect(backoffMs(10, 1000, 10_000)).toBe(10_000);
    expect(backoffMs(0, 1000, 10_000)).toBe(1000);
  });

  it("scheitert endgültig nach maxAttempts", () => {
    const now = new Date(0);
    expect(nextStateAfterFailure({ attempts: 5, maxAttempts: 5 }, now)).toEqual({ status: "FAILED", runAt: null });
    const retry = nextStateAfterFailure({ attempts: 1, maxAttempts: 5 }, now);
    expect(retry.status).toBe("PENDING");
    expect(retry.runAt?.getTime()).toBe(backoffMs(1));
  });
});

describe("Ereignisse", () => {
  it("kodiert und dekodiert den Umschlag", () => {
    const text = encodeEvent("job.enqueued", { jobType: "system.noop" }, new Date(0));
    expect(decodeEvent(text)).toEqual({ type: "job.enqueued", data: { jobType: "system.noop" }, at: new Date(0).toISOString() });
  });

  it("ignoriert Unsinn", () => {
    expect(decodeEvent("kein json")).toBeNull();
    expect(decodeEvent('{"type":1}')).toBeNull();
    expect(decodeEvent(null)).toBeNull();
  });

  it("lehnt zu große Nutzlasten ab", () => {
    expect(() => encodeEvent("job.enqueued", { jobType: "x".repeat(9000) })).toThrow(/zu groß/);
  });
});

describe("Job-Registry", () => {
  it("verbietet doppelte Typen", () => {
    const fn = async () => {};
    expect(() => mergeHandlers({ "system.noop": fn }, { "system.noop": fn })).toThrow(/doppelt/);
    expect(Object.keys(mergeHandlers({ "system.noop": fn }, {}))).toEqual(["system.noop"]);
  });
});
