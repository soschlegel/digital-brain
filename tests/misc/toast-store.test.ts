import { describe, expect, it, vi } from "vitest";

import { createToastStore, TOAST_DURATION_MS } from "@/components/ui/toast-store";

/** Uhr zum Weiterdrehen statt echter Wartezeit. */
function fakeTimers() {
  let now = 0;
  let seq = 0;
  const pending = new Map<number, { at: number; fn: () => void }>();
  return {
    timers: {
      set: (fn: () => void, ms: number) => {
        const id = ++seq;
        pending.set(id, { at: now + ms, fn });
        return id;
      },
      clear: (h: unknown) => void pending.delete(h as number),
    },
    advance(ms: number) {
      now += ms;
      for (const [id, t] of [...pending]) {
        if (t.at <= now) {
          pending.delete(id);
          t.fn();
        }
      }
    },
  };
}

describe("createToastStore", () => {
  it("zeigt eine Meldung und blendet sie nach der Dauer aus", () => {
    const clock = fakeTimers();
    const store = createToastStore(clock.timers);
    const listener = vi.fn();
    store.subscribe(listener);
    store.show({ message: "„Haushalt“ ausgeblendet" });
    expect(store.get()?.message).toBe("„Haushalt“ ausgeblendet");
    clock.advance(TOAST_DURATION_MS - 1);
    expect(store.get()).not.toBeNull();
    clock.advance(1);
    expect(store.get()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("liefert denselben Gegenstand, solange die Meldung steht (useSyncExternalStore)", () => {
    const store = createToastStore(fakeTimers().timers);
    store.show({ message: "a" });
    expect(store.get()).toBe(store.get());
  });

  it("eine neue Meldung ersetzt die alte; deren Ablauf trifft die neue nicht", () => {
    const clock = fakeTimers();
    const store = createToastStore(clock.timers);
    store.show({ message: "alt" });
    clock.advance(TOAST_DURATION_MS - 100);
    store.show({ message: "neu" });
    clock.advance(200);
    expect(store.get()?.message).toBe("neu");
  });

  it("Aktion: Meldung verschwindet sofort, Aktion läuft genau einmal", async () => {
    const store = createToastStore(fakeTimers().timers);
    const run = vi.fn();
    const id = store.show({ message: "x", action: { label: "Rückgängig", run } });
    await store.runAction(id);
    await store.runAction(id);
    expect(run).toHaveBeenCalledTimes(1);
    expect(store.get()).toBeNull();
  });

  it("pausiert, solange Zeiger oder Fokus darauf liegen; danach volle Dauer", () => {
    const clock = fakeTimers();
    const store = createToastStore(clock.timers);
    const id = store.show({ message: "x", durationMs: 1000 });
    clock.advance(900);
    store.pause(id);
    clock.advance(5000);
    expect(store.get()).not.toBeNull();
    store.resume(id);
    clock.advance(999);
    expect(store.get()).not.toBeNull();
    clock.advance(1);
    expect(store.get()).toBeNull();
  });

  it("schließen mit fremder Kennung lässt die aktuelle Meldung stehen", () => {
    const store = createToastStore(fakeTimers().timers);
    const first = store.show({ message: "a" });
    store.show({ message: "b" });
    store.dismiss(first);
    expect(store.get()?.message).toBe("b");
  });
});
