import { afterEach, describe, expect, it, vi } from "vitest";

import { ownChangeOutcome, runOwnChange } from "@/components/realtime/own-changes";
import { currentChangeId, withChangeId } from "@/lib/realtime/change-id";
import { decodeEvent, encodeEvent } from "@/lib/realtime/events";

const data = { jobType: "system.noop" };

describe("Kennung einer Änderung im Ereignis", () => {
  it("steht im Umschlag, auch nach await, und nur innerhalb der Änderung", async () => {
    const inside = await withChangeId("abc-12345678", async () => {
      await Promise.resolve();
      return decodeEvent(encodeEvent("job.enqueued", data));
    });
    expect(inside?.changeId).toBe("abc-12345678");
    expect(decodeEvent(encodeEvent("job.enqueued", data))).not.toHaveProperty("changeId");
  });

  it.each([undefined, null, 7, "", "kurz", "x".repeat(65), "mit leer zeichen", { a: 1 }])("unbrauchbarer Wert %j gilt als fehlend", async (raw) => {
    expect(await withChangeId(raw, async () => currentChangeId() ?? "keine")).toBe("keine");
  });
});

describe("eigene Änderungen im Browser", () => {
  afterEach(() => vi.useRealTimers());

  it("Ereignis vor der Antwort: Ausgang steht erst mit ihr fest", async () => {
    let id = "";
    let answer!: (r: { ok: boolean }) => void;
    const run = runOwnChange((changeId) => {
      id = changeId;
      return new Promise<{ ok: boolean }>((r) => (answer = r));
    });
    // Der Server muss die Kennung annehmen.
    expect(await withChangeId(id, async () => currentChangeId())).toBe(id);
    const outcome = ownChangeOutcome(id);
    expect(outcome).not.toBeNull();
    answer({ ok: true });
    await expect(outcome).resolves.toBe(true);
    await expect(run).resolves.toEqual({ ok: true });
  });

  it("gescheitert oder ungewiss: Das Ereignis zählt doch", async () => {
    let id = "";
    await runOwnChange(async (c) => ((id = c), { ok: false }));
    await expect(ownChangeOutcome(id)).resolves.toBe(false);
    await expect(runOwnChange(async (c) => ((id = c), Promise.reject(new Error("weg"))))).rejects.toThrow("weg");
    await expect(ownChangeOutcome(id)).resolves.toBe(false);
  });

  it("fremde Ereignisse und solche ohne Kennung sind nie eigene; alte Kennungen verfallen", async () => {
    vi.useFakeTimers();
    let id = "";
    await runOwnChange(async (c) => ((id = c), { ok: true }));
    expect(ownChangeOutcome(undefined)).toBeNull();
    expect(ownChangeOutcome("fremd-1234567")).toBeNull();
    expect(ownChangeOutcome(id)).not.toBeNull();
    vi.advanceTimersByTime(60_001);
    expect(ownChangeOutcome(id)).toBeNull();
  });
});
