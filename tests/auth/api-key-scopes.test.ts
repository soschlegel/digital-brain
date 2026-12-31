/**
 * Anzeige der Zugriffe eines API-Keys (app/(app)/einstellungen/api-keys/scopes.ts):
 * Bündeln für die Liste, Filter und Zusammenfassung der Auswahl.
 */
import { describe, expect, it } from "vitest";

import { groupScopes, matchTarget, selectionSummary, type ScopeTarget } from "@/app/(app)/einstellungen/api-keys/scopes";

const project = (name: string) => ({ project: { id: name, name }, topic: null });
const topic = (parent: string, name: string) => ({ project: null, topic: { id: name, name, project: { name: parent } } });

const garten: ScopeTarget = {
  projectId: "g",
  projectName: "Garten",
  projectReadable: true,
  topics: [
    { id: "beete", name: "Beete" },
    { id: "kueche", name: "Kräuterküche" },
  ],
};
const haus: ScopeTarget = { projectId: "h", projectName: "Haus", projectReadable: false, topics: [{ id: "dach", name: "Dach" }] };

describe("groupScopes", () => {
  it("bündelt nach Recht; Ziele ohne Zugriff stehen nur unter „kein Zugriff mehr“", () => {
    expect(
      groupScopes([
        { ...project("Werkstatt"), access: "WRITE", available: true },
        { ...topic("Garten", "Beete"), access: "WRITE", available: true },
        { ...project("Archiv"), access: "READ", available: true },
        { ...project("Weg"), access: "WRITE", available: false },
      ]),
    ).toEqual({ write: ["Garten / Beete", "Werkstatt"], read: ["Archiv"], lost: ["Weg (Schreiben)"] });
  });
});

describe("matchTarget", () => {
  it("leere Suche zeigt alles, ohne aufzuklappen", () => {
    const m = matchTarget(garten, "  ");
    expect(m.visible).toBe(true);
    expect(m.topicHit).toBe(false);
    expect([...m.topicIds]).toEqual(["beete", "kueche"]);
  });

  it("Treffer im Projektnamen zeigt alle Topics, Groß/Klein egal", () => {
    const m = matchTarget(garten, "GART");
    expect(m.visible).toBe(true);
    expect(m.topicHit).toBe(false);
    expect(m.topicIds.size).toBe(2);
  });

  it("Treffer im Topic klappt auf und zeigt nur dieses; Umlaute auch ausgeschrieben", () => {
    for (const q of ["küche", "kueche", "garten küche"]) {
      const m = matchTarget(garten, q);
      expect(m.topicHit, q).toBe(true);
      expect([...m.topicIds], q).toEqual(["kueche"]);
    }
  });

  it("ohne Treffer ausgeblendet", () => {
    expect(matchTarget(garten, "dach").visible).toBe(false);
    expect(matchTarget(garten, "garten dach").visible).toBe(false);
  });
});

describe("selectionSummary", () => {
  it("nennt alle gewählten Ziele mit Recht", () => {
    expect(selectionSummary([garten, haus], {})).toBe("Noch nichts ausgewählt.");
    expect(selectionSummary([garten, haus], { "p:g": "WRITE", "t:beete": "", "t:dach": "READ" })).toBe("2 ausgewählt: Garten (Schreiben), Haus / Dach (Lesen)");
  });
});
