/**
 * Rückfrage beim Verlassen, solange gespeichert wird
 * (`components/leave-guard.ts`): Der Zähler hält genau einen Listener, und
 * nur, solange mindestens ein Vorgang läuft. Dass die Bedienelemente ihn bei
 * Erfolg, Fehler und Unmount freigeben, prüft e2e/speichern-verlassen.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { beginSaving } from "@/components/leave-guard";

const add = vi.fn();
const remove = vi.fn();
let target: EventTarget;

/** Fragt der Browser beim Verlassen nach? */
function asks(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(() => {
  add.mockClear();
  remove.mockClear();
  target = new EventTarget();
  vi.stubGlobal("window", {
    addEventListener: (type: string, fn: EventListener) => {
      add(type);
      target.addEventListener(type, fn);
    },
    removeEventListener: (type: string, fn: EventListener) => {
      remove(type);
      target.removeEventListener(type, fn);
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("beginSaving", () => {
  it("fragt nur, solange gespeichert wird, und hinterlässt danach keinen Listener", () => {
    expect(asks()).toBe(false);
    const end = beginSaving();
    expect(asks()).toBe(true);
    end();
    expect(asks()).toBe(false);
    expect(add).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("zählt mehrere Vorgänge: erst nach dem letzten ist Schluss, ein Listener reicht", () => {
    const first = beginSaving();
    const second = beginSaving();
    expect(add).toHaveBeenCalledTimes(1);
    first();
    expect(asks()).toBe(true);
    second();
    expect(asks()).toBe(false);
  });

  it("doppeltes Beenden zählt einmal und nimmt keinem anderen Vorgang die Rückfrage", () => {
    const first = beginSaving();
    const second = beginSaving();
    first();
    first();
    expect(asks()).toBe(true);
    second();
    expect(asks()).toBe(false);
    // Und danach geht es von vorn.
    const again = beginSaving();
    expect(asks()).toBe(true);
    again();
    expect(asks()).toBe(false);
  });
});
