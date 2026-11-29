import { describe, expect, it } from "vitest";

import { groupTasks, taskGroupOf } from "@/lib/tasks/groups";
import {
  appendTaskLine,
  cleanNewTaskText,
  extractMentions,
  lineOrigin,
  parseTasks,
  reconcileTasks,
  resolveMentions,
  setTaskLineDone,
  versionLines,
  type IndexedTask,
} from "@/lib/tasks/parse";

describe("Aufgaben-Parser", () => {
  it("erkennt Aufgabenzeilen in Listen, Einrückung, Nummern und Zitaten — nicht in Codeblöcken", () => {
    const md = [
      "# Liste", // 0
      "- [ ] Milch", // 1
      "* [x] Brot", // 2
      "  + [X] eingerückt", // 3
      "1. [ ] nummeriert", // 4
      "> - [ ] im Zitat", // 5
      "```", // 6
      "- [ ] im Code", // 7
      "```", // 8
      "~~~~md", // 9
      "- [ ] auch Code", // 10
      "~~~~", // 11
      "- [ ]", // 12 leer
      "-[ ] ohne Leerzeichen", // 13
      "- [ ]  Zwei  Leer  ", // 14
      "Text mit [ ] Klammer", // 15
    ].join("\n");
    const t = parseTasks(md);
    expect(t.map((x) => [x.line, x.done, x.text])).toEqual([
      [1, false, "Milch"],
      [2, true, "Brot"],
      [3, true, "eingerückt"],
      [4, false, "nummeriert"],
      [5, false, "im Zitat"],
      [14, false, "Zwei  Leer"],
    ]);
    expect(t[5].normText).toBe("zwei leer");
    expect(t.map((x) => x.position)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("Abhaken ändert genau ein Zeichen", () => {
    const md = "a\n- [ ] eins\n  - [x] zwei\n> 1. [ ] drei";
    const t = parseTasks(md);
    const once = setTaskLineDone(md, t[0], true);
    expect(once).toBe("a\n- [x] eins\n  - [x] zwei\n> 1. [ ] drei");
    expect(setTaskLineDone(md, t[1], false)).toBe("a\n- [ ] eins\n  - [ ] zwei\n> 1. [ ] drei");
    expect(setTaskLineDone(md, t[2], true)).toBe("a\n- [ ] eins\n  - [x] zwei\n> 1. [x] drei");
    expect(() => setTaskLineDone("x\nanders", t[0], true)).toThrow();
  });

  it("Mentions: @Name, mit Punkt/Bindestrich, keine E-Mail-Adressen", () => {
    expect(extractMentions("Geschenk @bea und @Anna-Lena. Mail an x@example.org, @max.")).toEqual(["bea", "Anna-Lena", "max"]);
  });

  it("Zuordnung: Anzeigename, erstes Wort, E-Mail-Teil — nur eindeutig", () => {
    const members = [
      { id: "1", name: "Bea Beispiel", email: "bea@example.org" },
      { id: "2", name: "Björn Muster", email: "bm@example.org" },
      { id: "3", name: "Bea Zweite", email: "bz@example.org" },
      { id: "4", name: null, email: "kai.k@example.org" },
    ];
    expect(resolveMentions(["bjorn"], members)).toEqual(["2"]);
    expect(resolveMentions(["BjörnMuster"], members)).toEqual(["2"]);
    expect(resolveMentions(["bm"], members)).toEqual(["2"]);
    expect(resolveMentions(["kai.k"], members)).toEqual(["4"]);
    // „bea“: erster Vorname zweier Personen UND E-Mail von Nr. 1 → mehrdeutig.
    expect(resolveMentions(["bea"], members)).toEqual([]);
    expect(resolveMentions(["unbekannt"], members)).toEqual([]);
  });

  it("Schnelleingabe: Text bereinigen und anhängen", () => {
    expect(cleanNewTaskText("  - [ ] Milch\n kaufen ")).toBe("Milch kaufen");
    expect(cleanNewTaskText("[x] fertig")).toBe("fertig");
    expect(appendTaskLine("", "a")).toEqual({ content: "- [ ] a\n", line: 0 });
    expect(appendTaskLine("- [ ] a\n\n", "b")).toEqual({ content: "- [ ] a\n- [ ] b\n", line: 1 });
    expect(appendTaskLine("Text", "b")).toEqual({ content: "Text\n\n- [ ] b\n", line: 2 });
  });
});

describe("Aufgaben-Abgleich: stabile Kennung", () => {
  const idx = (texts: string[]): IndexedTask[] => texts.map((t, i) => ({ id: `id${i}`, normText: t, position: i }));
  const next = (texts: string[]) => texts.map((t, i) => ({ normText: t, position: i }));

  it("gleicher Text behält die Id, auch nach Einfügen und Umstellen", () => {
    const before = idx(["milch", "brot", "eier"]);
    expect(reconcileTasks(before, next(["neu", "milch", "brot", "eier"]))).toEqual([null, "id0", "id1", "id2"]);
    expect(reconcileTasks(before, next(["eier", "milch", "brot"]))).toEqual(["id2", "id0", "id1"]);
  });

  it("Duplikate werden in Reihenfolge zugeordnet", () => {
    const before = idx(["anrufen", "anrufen"]);
    expect(reconcileTasks(before, next(["x", "anrufen", "anrufen", "anrufen"]))).toEqual([null, "id0", "id1", null]);
  });

  it("Umbenennen und Tippfehler behalten die Id", () => {
    const before = idx(["milch kaufen bis freitag", "steuer machen"]);
    expect(reconcileTasks(before, next(["milch und butter kaufen bis freitag", "steuererklärung machen"]))).toEqual(["id0", "id1"]);
  });

  it("völlig neuer Text ist eine neue Aufgabe; Gelöschtes fällt weg", () => {
    const before = idx(["milch", "steuer"]);
    expect(reconcileTasks(before, next(["urlaub buchen"]))).toEqual([null]);
    expect(reconcileTasks(before, next(["steuer"]))).toEqual(["id1"]);
  });

  it("bei zwei ähnlichen Kandidaten gewinnt die nähere Position", () => {
    const before = idx(["bericht a schreiben", "bericht b schreiben"]);
    expect(reconcileTasks(before, next(["bericht a schreiben!", "bericht b schreiben!"]))).toEqual(["id0", "id1"]);
  });
});

describe("Herkunft einer Zeile", () => {
  const v = (iso: string, content: string) => ({ createdAt: new Date(iso), lines: versionLines(content) });
  it("älteste Version einer ununterbrochenen Reihe", () => {
    const versions = [v("2026-11-25T10:00:00Z", "a\n- [ ] morgen x"), v("2026-11-22T10:00:00Z", "- [ ] morgen x"), v("2026-11-20T10:00:00Z", "anders")];
    const fb = new Date("2026-11-29T00:00:00Z");
    expect(lineOrigin(versions, "- [ ] morgen x", fb).toISOString()).toBe("2026-11-22T10:00:00.000Z");
    expect(lineOrigin(versions, "a", fb).toISOString()).toBe("2026-11-25T10:00:00.000Z");
    expect(lineOrigin(versions, "fehlt", fb)).toBe(fb);
  });
});

describe("Gruppen nach Fälligkeit", () => {
  // Mittwoch, 25.11.2026, 23:30 Berlin (UTC schon der 25., 22:30)
  const now = new Date("2026-11-25T22:30:00Z");
  it("überfällig, heute, nächste 7 Tage, später, ohne Datum, erledigt", () => {
    expect(taskGroupOf({ done: false, dueDate: "2026-11-24" }, now)).toBe("overdue");
    expect(taskGroupOf({ done: false, dueDate: "2026-11-25" }, now)).toBe("today");
    expect(taskGroupOf({ done: false, dueDate: "2026-11-26" }, now)).toBe("next7");
    expect(taskGroupOf({ done: false, dueDate: "2026-11-30" }, now)).toBe("next7");
    expect(taskGroupOf({ done: false, dueDate: "2026-12-02" }, now)).toBe("next7");
    expect(taskGroupOf({ done: false, dueDate: "2026-12-03" }, now)).toBe("later");
    expect(taskGroupOf({ done: false, dueDate: null }, now)).toBe("none");
    expect(taskGroupOf({ done: true, dueDate: "2026-11-24" }, now)).toBe("done");
    // Kurz nach Mitternacht in Berlin ist der 25. schon gestern.
    expect(taskGroupOf({ done: false, dueDate: "2026-11-25" }, new Date("2026-11-25T23:30:00Z"))).toBe("overdue");
  });
  it("am Sonntag steht Montag unter „Nächste 7 Tage“, nicht unter „Später“", () => {
    // Sonntag, 29.11.2026, 20:00 Berlin
    const sunday = new Date("2026-11-29T19:00:00Z");
    expect(taskGroupOf({ done: false, dueDate: "2026-11-29" }, sunday)).toBe("today");
    expect(taskGroupOf({ done: false, dueDate: "2026-11-30" }, sunday)).toBe("next7");
    expect(taskGroupOf({ done: false, dueDate: "2026-12-06" }, sunday)).toBe("next7");
    expect(taskGroupOf({ done: false, dueDate: "2026-12-07" }, sunday)).toBe("later");
    // Über die Zeitumstellung hinweg zählen Kalendertage, nicht 24-h-Blöcke
    const beforeDst = new Date("2027-03-25T12:00:00Z");
    expect(taskGroupOf({ done: false, dueDate: "2027-04-01" }, beforeDst)).toBe("next7");
    expect(taskGroupOf({ done: false, dueDate: "2027-04-02" }, beforeDst)).toBe("later");
  });
  it("Reihenfolge der Gruppen", () => {
    const g = groupTasks(
      [
        { done: false, dueDate: null },
        { done: true, dueDate: null },
        { done: false, dueDate: "2026-11-20" },
      ],
      now,
    );
    expect(g.map((x) => x.key)).toEqual(["overdue", "none", "done"]);
  });
});
