/**
 * Auswahl (`components/settings/choice-form.tsx`): was sie während und nach
 * dem Speichern zeigt, ihr HTML ohne JavaScript, und die Fehlerwege ihrer
 * Actions (`preferences-actions.ts`): Ablehnung wird zur Meldung, ein
 * unerwarteter Fehler fliegt weiter (im Browser fängt ihn `guardFormAction`).
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const setCookie = vi.fn();
const revalidatePath = vi.fn();
const requireActor = vi.fn();
const upsert = vi.fn();
vi.mock("next/headers", () => ({ cookies: async () => ({ set: setCookie }) }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/auth/session", () => ({ requireActor }));
vi.mock("@/lib/prisma", () => ({ prisma: { userPreference: { upsert } } }));

const { setProjectOrderAction, setStartViewAction, setThemeAction } = await import("@/app/(app)/einstellungen/preferences-actions");
const { ChoiceForm } = await import("@/components/settings/choice-form");
const { choiceView } = await import("@/components/ui/switch-state");
const { UnauthenticatedError } = await import("@/lib/errors");

const idle = { ok: false };

describe("choiceView", () => {
  it("zeigt während des Speicherns schon die Wahl, ohne alte Meldung", () => {
    expect(choiceView({ value: "alles", target: "ruhig", pending: true, state: { ok: false, error: "von vorhin" } })).toEqual({ shown: "ruhig", error: null });
  });

  it("zeigt danach den gespeicherten Stand", () => {
    expect(choiceView({ value: "ruhig", target: "ruhig", pending: false, state: { ok: true } })).toEqual({ shown: "ruhig", error: null });
    expect(choiceView({ value: "alles", target: null, pending: false, state: idle })).toEqual({ shown: "alles", error: null });
  });

  it("springt bei einem Fehler zurück und meldet ihn", () => {
    expect(choiceView({ value: "alles", target: "ruhig", pending: false, state: { ok: false, error: "Geht nicht." } })).toEqual({ shown: "alles", error: "Geht nicht." });
  });
});

describe("ChoiceForm", () => {
  it("ist ohne JavaScript ein Formular mit der gespeicherten Wahl und „Speichern“", () => {
    const html = renderToStaticMarkup(
      createElement(ChoiceForm<"alles" | "ruhig">, {
        action: async () => idle,
        name: "startView",
        legend: "Startansicht",
        value: "ruhig",
        options: [
          { value: "alles", label: "Alles" },
          { value: "ruhig", label: "Ruhig" },
        ],
      }),
    );
    expect(html).toMatch(/<input(?=[^>]*value="ruhig")(?=[^>]*checked="")[^>]*>/);
    expect(html).not.toMatch(/<input(?=[^>]*value="alles")(?=[^>]*checked="")[^>]*>/);
    expect(html).toContain('type="submit"');
    expect(html).not.toContain('role="alert"');
  });
});

describe("Actions der Auswahl", () => {
  const cases = [
    { name: "Farbschema", action: setThemeAction, field: "theme", good: "dunkel" },
    { name: "Reihenfolge", action: setProjectOrderAction, field: "order", good: "zuletzt" },
    { name: "Startansicht", action: setStartViewAction, field: "startView", good: "ruhig" },
  ];
  const form = (field: string, value: string) => {
    const data = new FormData();
    data.set(field, value);
    return data;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    requireActor.mockResolvedValue({ kind: "session", userId: "u1" });
    upsert.mockImplementation(async ({ create }: { create: Record<string, unknown> }) => ({ theme: "system", navHidden: [], navShown: [], projectOrder: "alphabetisch", ...create }));
  });

  it.each(cases)("$name: gespeichert", async ({ action, field, good }) => {
    expect(await action(idle, form(field, good))).toMatchObject({ ok: true });
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it.each(cases)("$name: ungültiger Wert und abgelaufene Sitzung werden zur Meldung", async ({ action, field, good }) => {
    const invalid = await action(idle, form(field, "quatsch"));
    expect(invalid.ok).toBe(false);
    expect(invalid.error).toMatch(/^Unbekannte/);
    requireActor.mockRejectedValue(new UnauthenticatedError());
    const loggedOut = await action(idle, form(field, good));
    expect(loggedOut).toMatchObject({ ok: false, error: new UnauthenticatedError().message });
    expect(upsert).not.toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
  });

  it.each(cases)("$name: ein unerwarteter Fehler wird nicht verschluckt", async ({ action, field, good }) => {
    upsert.mockRejectedValue(new Error("Datenbank weg"));
    await expect(action(idle, form(field, good))).rejects.toThrow("Datenbank weg");
    expect(setCookie).not.toHaveBeenCalled();
  });
});
