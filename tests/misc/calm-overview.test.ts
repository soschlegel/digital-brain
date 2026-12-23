/**
 * Ruhige Startansicht, reine Teile: Auswahl der drei Dinge, Platz des
 * Fundstücks, Textanfang, ruhige Fälligkeit, Startansicht-Werte.
 */
import { describe, expect, it } from "vitest";

import { CALM_MAX, findExcerpt, findIndex, pickCalmToday } from "@/lib/overview/calm";
import { showCalm, startViewOf } from "@/lib/preferences/start-view";
import type { ResurfaceItem } from "@/lib/resurface/service";
import { calmDueLabel } from "@/lib/tasks/calm-due";
import type { TaskItem } from "@/lib/tasks/service";

const task = (id: string, mine: boolean): TaskItem => ({ id, mine } as TaskItem);
const res = (id: string): ResurfaceItem => ({ id, type: "NOTE" } as ResurfaceItem);
const ids = (r: ReturnType<typeof pickCalmToday>) => r.entries.map((e) => (e.kind === "task" ? e.task.id : `r:${e.item.id}`));

describe("Ruhige Startansicht: Auswahl „Heute“", () => {
  it("meine vor nicht zugewiesenen, Reihenfolge sonst unverändert, höchstens drei", () => {
    const r = pickCalmToday([task("u1", false), task("m1", true), task("u2", false), task("m2", true)], [res("a")]);
    expect(ids(r)).toEqual(["m1", "m2", "u1"]);
    expect(r.entries).toHaveLength(CALM_MAX);
    expect(r.more).toBe("heute");
  });

  it("freie Plätze gehen an „Wieder da“; mehr → Link zu „Wieder da“", () => {
    expect(ids(pickCalmToday([task("m1", true)], [res("a"), res("b")]))).toEqual(["m1", "r:a", "r:b"]);
    expect(pickCalmToday([task("m1", true)], [res("a"), res("b")]).more).toBeNull();
    expect(pickCalmToday([task("m1", true)], [res("a"), res("b"), res("c")]).more).toBe("wieder-da");
    expect(pickCalmToday([], [])).toEqual({ entries: [], more: null });
  });
});

describe("Ruhige Startansicht: Fundstück", () => {
  it("Platz im Bereich, gleich für Person und Tag, anders für andere Tage oder Personen", () => {
    for (const total of [1, 2, 3, 7, 1000]) {
      for (let s = 0; s < 20; s++) {
        const i = findIndex("u1", "2030-12-10", s, total);
        expect(i).toBeGreaterThanOrEqual(0);
        expect(i).toBeLessThan(total);
      }
    }
    expect(findIndex("u1", "2030-12-10", 0, 1000)).toBe(findIndex("u1", "2030-12-10", 0, 1000));
    const days = new Set(Array.from({ length: 10 }, (_, d) => findIndex("u1", `2030-12-${String(d + 10)}`, 0, 1000)));
    expect(days.size).toBeGreaterThan(5);
    const users = new Set(Array.from({ length: 10 }, (_, u) => findIndex(`u${u}`, "2030-12-10", 0, 1000)));
    expect(users.size).toBeGreaterThan(5);
    expect(findIndex("u1", "2030-12-10", 5, 0)).toBe(0);
  });

  it("„Anderes zeigen“ zeigt nie dasselbe wie eben (ab zwei Kandidaten)", () => {
    for (const total of [2, 3, 5]) {
      for (let s = 1; s < 50; s++) expect(findIndex("u1", "2030-12-10", s, total)).not.toBe(findIndex("u1", "2030-12-10", s - 1, total));
    }
  });

  it("Textanfang ohne Markdown, an der Wortgrenze gekürzt", () => {
    expect(findExcerpt("# Titel\n\n- [ ] **Milch** kaufen\n\n```js\nx\n```", true)).toBe("Milch kaufen [Code]");
    const long = findExcerpt("wort ".repeat(100), false, 30);
    expect(long.length).toBeLessThanOrEqual(32);
    expect(long.endsWith(" …")).toBe(true);
    expect(findExcerpt("   \n---\n", true)).toBe("");
  });
});

describe("Ruhige Fälligkeit und Startansicht", () => {
  const now = new Date("2030-12-10T11:00:00Z");
  it("heute, seit gestern, seit Datum — nie „überfällig“", () => {
    expect(calmDueLabel({ dueDate: "2030-12-10", dueTime: null }, now)).toBe("heute");
    expect(calmDueLabel({ dueDate: "2030-12-10", dueTime: "15:00" }, now)).toBe("heute 15:00");
    expect(calmDueLabel({ dueDate: "2030-12-09", dueTime: null }, now)).toBe("seit gestern");
    expect(calmDueLabel({ dueDate: "2030-12-02", dueTime: "09:00" }, now)).toBe("seit 2.12.");
    expect(calmDueLabel({ dueDate: "2029-11-30", dueTime: null }, now)).toBe("seit 30.11.2029");
    expect(calmDueLabel({ dueDate: null, dueTime: null }, now)).toBeNull();
  });

  it("Startansicht: Standard „alles“, ruhig nur ohne ?ansicht=alles", () => {
    expect(startViewOf(undefined)).toBe("alles");
    expect(startViewOf("bunt")).toBe("alles");
    expect(startViewOf("ruhig")).toBe("ruhig");
    expect(showCalm("alles", undefined)).toBe(false);
    expect(showCalm("ruhig", undefined)).toBe(true);
    expect(showCalm("ruhig", "alles")).toBe(false);
    expect(showCalm("ruhig", "irgendwas")).toBe(true);
  });
});
