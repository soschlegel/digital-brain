import { describe, expect, it } from "vitest";

import type { Actor } from "@/lib/access";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import { loadSidebar, recordVisit } from "@/lib/navigation/service";
import { visibleNavKeys } from "@/lib/preferences/nav";
import { getPreferences, setNavItem, setProjectOrder, setTheme } from "@/lib/preferences/service";
import { prisma } from "@/lib/prisma";
import { updateProject } from "@/lib/projects/service";

import { hasTestDb, makeProject, makeUser } from "./helpers";

describe.skipIf(!hasTestDb)("Persönliche Einstellungen der Oberfläche", () => {
  it("Standardwerte ohne Zeile; Farbschema nur aus der Liste; je Person", async () => {
    const { actor } = await makeUser();
    const { actor: other } = await makeUser();
    expect(await getPreferences(actor.userId)).toEqual({ theme: "system", navHidden: [], navShown: [], projectOrder: "alphabetisch" });
    await setTheme(actor, "dunkel");
    expect((await getPreferences(actor.userId)).theme).toBe("dunkel");
    expect((await getPreferences(other.userId)).theme).toBe("system");
    for (const bad of ["dark", "", "DUNKEL", "dunkel; x", 1, null]) await expect(setTheme(actor, bad)).rejects.toThrow();
    expect((await getPreferences(actor.userId)).theme).toBe("dunkel");
  });

  it("Navigation: aus/an, Zusatzpunkte, Übersicht fest, unbekannte Schlüssel abgelehnt", async () => {
    const { actor } = await makeUser();
    await setNavItem(actor, "transfer", "0");
    await setNavItem(actor, "hilfe", true);
    let p = await getPreferences(actor.userId);
    expect(p.navHidden).toEqual(["transfer"]);
    expect(p.navShown).toEqual(["hilfe"]);
    expect(visibleNavKeys(p, { inbox: false, shares: false })).toEqual(["uebersicht", "heute", "aufgaben", "notizen", "projekte", "suche", "hilfe"]);
    await setNavItem(actor, "transfer", "1");
    p = await getPreferences(actor.userId);
    expect(p.navHidden).toEqual([]);
    await expect(setNavItem(actor, "uebersicht", false)).rejects.toBeInstanceOf(ValidationError);
    await expect(setNavItem(actor, "verwaltung", false)).rejects.toThrow();
    await expect(setNavItem(actor, "notizen", "ja")).rejects.toThrow();
    // Handarbeit in der Datenbank (unbekannter Schlüssel) wird beim Lesen ignoriert.
    await prisma.userPreference.update({ where: { userId: actor.userId }, data: { navHidden: ["gibtsnicht", "notizen"] } });
    expect((await getPreferences(actor.userId)).navHidden).toEqual(["notizen"]);
  });

  it("Nur Web-Sitzung: API-Keys ändern nichts", async () => {
    const { user } = await makeUser();
    const key: Actor = { kind: "apiKey", userId: user.id, userRole: "USER", apiKeyId: "k", scopes: [] };
    await expect(setTheme(key, "hell")).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setNavItem(key, "transfer", false)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setProjectOrder(key, "zuletzt")).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("Reihenfolge „zuletzt benutzt“: jüngster Besuch an Projekt oder Topic zuerst; Symbol aus der Liste", async () => {
    const { user, actor } = await makeUser();
    const a = await makeProject(user.id, []);
    const b = await makeProject(user.id, ["t"]);
    const c = await makeProject(user.id, []);
    const t0 = Date.now() - 60_000;
    await recordVisit(actor, { projectId: a.id, topicId: null }, new Date(t0));
    await recordVisit(actor, { projectId: b.id, topicId: b.topics[0].id }, new Date(t0 + 10_000));
    await setProjectOrder(actor, "zuletzt");
    expect((await getPreferences(actor.userId)).projectOrder).toBe("zuletzt");
    await expect(setProjectOrder(actor, "zufall")).rejects.toThrow();

    const ids = [a.id, b.id, c.id];
    const recent = (await loadSidebar(actor, { order: "zuletzt" })).filter((p) => ids.includes(p.id)).map((p) => p.id);
    expect(recent).toEqual([b.id, a.id, c.id]);
    const alpha = (await loadSidebar(actor, { order: "alphabetisch" })).filter((p) => ids.includes(p.id)).map((p) => p.id);
    expect(alpha).toEqual([...ids].sort((x, y) => [a, b, c].find((p) => p.id === x)!.name.localeCompare([a, b, c].find((p) => p.id === y)!.name)));
    const sb = (await loadSidebar(actor)).find((p) => p.id === b.id)!;
    expect(sb.topics[0].lastVisit).toBe(t0 + 10_000);
    expect(sb.icon).toBeNull();

    // Symbol: nur Schlüssel der Liste; fehlt = unverändert; „keins“ = keins.
    await updateProject(actor, a.id, { name: a.name, icon: "garten" });
    expect((await loadSidebar(actor)).find((p) => p.id === a.id)?.icon).toBe("garten");
    for (const bad of ["<svg onload=x>", "https://example.org/x.svg", "Garten", "blume"]) {
      await expect(updateProject(actor, a.id, { name: a.name, icon: bad })).rejects.toThrow();
    }
    await updateProject(actor, a.id, { name: a.name });
    expect((await loadSidebar(actor)).find((p) => p.id === a.id)?.icon).toBe("garten");
    await updateProject(actor, a.id, { name: a.name, icon: "keins" });
    expect((await loadSidebar(actor)).find((p) => p.id === a.id)?.icon).toBeNull();
  });
});
