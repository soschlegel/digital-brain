/**
 * Schalter (`components/ui/switch.tsx`): was er während und nach dem
 * Speichern zeigt, und sein HTML (Rolle, Beschriftung, gesperrt).
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SettingSwitch } from "@/components/ui/switch";
import { switchView } from "@/components/ui/switch-state";

const idle = { ok: false };

describe("switchView", () => {
  it("zeigt vor dem ersten Umschalten nur den gespeicherten Zustand", () => {
    expect(switchView({ on: true, target: null, pending: false, state: idle })).toEqual({ shown: true, error: null, message: null });
  });

  it("zeigt während des Speicherns schon den gewünschten Zustand, ohne alte Meldung", () => {
    const state = { ok: false, error: "von vorhin" };
    expect(switchView({ on: false, target: true, pending: true, state })).toEqual({ shown: true, error: null, message: null });
  });

  it("springt bei einem Fehler zurück und meldet ihn", () => {
    const state = { ok: false, error: "Geht nicht." };
    expect(switchView({ on: false, target: true, pending: false, state })).toEqual({ shown: false, error: "Geht nicht.", message: null });
  });

  it("meldet den Erfolg, notfalls mit „Gespeichert.“ — auch ohne JavaScript (target null)", () => {
    expect(switchView({ on: true, target: true, pending: false, state: { ok: true, message: "Ist an." } }).message).toBe("Ist an.");
    expect(switchView({ on: true, target: true, pending: false, state: { ok: true } }).message).toBe("Gespeichert.");
    expect(switchView({ on: true, target: null, pending: false, state: { ok: true } }).message).toBe("Gespeichert.");
  });

  it("verschweigt die Meldung, wenn der Zustand inzwischen ein anderer ist", () => {
    expect(switchView({ on: false, target: true, pending: false, state: { ok: true, message: "Ist an." } })).toEqual({ shown: false, error: null, message: null });
  });
});

describe("SettingSwitch", () => {
  const html = (props: Partial<Parameters<typeof SettingSwitch>[0]> = {}) =>
    renderToStaticMarkup(createElement(SettingSwitch, { id: "x", label: "Posteingang", on: false, action: async () => ({ ok: true }), ...props }));

  it("ist ein beschrifteter Schalter mit Zustand und Erklärung", () => {
    const out = html({ on: true, hint: "Erklärung" });
    expect(out).toMatch(/<button id="x" type="submit" role="switch" aria-checked="true" aria-describedby="x-hint"/);
    expect(out).toMatch(/<label for="x"[^>]*>Posteingang<\/label>/);
    expect(out).toContain('id="x-hint"');
    expect(out).toContain('role="status"');
    expect(html()).toContain('aria-checked="false"');
    expect(html()).not.toContain("aria-describedby");
  });

  it("gesperrt und als Überschrift einer Karte", () => {
    expect(html({ disabled: true })).toMatch(/<button[^>]* disabled=""/);
    expect(html({ heading: true })).toMatch(/<h3[^>]*><label/);
  });
});
