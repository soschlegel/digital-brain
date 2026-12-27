/**
 * Aktionen in einem Aufklappmenü (components/menu-action.ts): Erfolg schließt
 * das Menü und meldet unten, Fehler lassen es offen, auf dem Server bleibt
 * die Server Action unverändert (Formular ohne JavaScript).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closingAction } from "@/components/menu-action";
import { showToast } from "@/components/ui/toast";
import type { ActionState } from "@/lib/action";

vi.mock("@/components/ui/toast", () => ({ showToast: vi.fn() }));

const start: ActionState = { ok: false };
const form = new FormData();
const act = (res: ActionState) => vi.fn(async () => res);

describe("closingAction", () => {
  beforeEach(() => {
    vi.mocked(showToast).mockClear();
    vi.stubGlobal("window", {});
  });
  afterEach(() => vi.unstubAllGlobals());

  it("Erfolg: Menü zu, Ergebnis unten, am Formular keine Meldung", async () => {
    const close = vi.fn();
    const res = await closingAction(act({ ok: true, seq: 1, message: "Als gesichtet markiert." }), close)(start, form);
    expect(close).toHaveBeenCalledOnce();
    expect(showToast).toHaveBeenCalledExactlyOnceWith({ message: "Als gesichtet markiert." });
    expect(res).toEqual({ ok: true, seq: 1, message: "" });
  });

  it("Text der Meldung bestimmt das Formular („Gespeichert.“ ohne eigene Meldung)", async () => {
    const text = (m?: string) => m ?? "Gespeichert.";
    await closingAction(act({ ok: true }), vi.fn(), text)(start, form);
    expect(showToast).toHaveBeenLastCalledWith({ message: "Gespeichert." });
    // Ohne jeden Text: nur schließen.
    vi.mocked(showToast).mockClear();
    const close = vi.fn();
    await closingAction(act({ ok: true }), close)(start, form);
    expect(close).toHaveBeenCalledOnce();
    expect(showToast).not.toHaveBeenCalled();
  });

  it("Fehler, Abbruch und Weiterleitung: Menü bleibt, keine Meldung unten", async () => {
    const close = vi.fn();
    const failed = { ok: false, error: "Kein Recht." };
    expect(await closingAction(act(failed), close)(start, form)).toEqual(failed);
    const thrown = new Error("NEXT_REDIRECT");
    await expect(closingAction(vi.fn().mockRejectedValue(thrown), close)(start, form)).rejects.toBe(thrown);
    expect(close).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it("außerhalb eines Menüs und auf dem Server: die Action selbst", () => {
    const action = act({ ok: true });
    expect(closingAction(action, null)).toBe(action);
    vi.unstubAllGlobals();
    expect(closingAction(action, vi.fn())).toBe(action);
  });
});
