/**
 * Planung der Erinnerungen (lib/reminders/plan.ts): Zeitpunkte, Vorlauf,
 * Ruhezeiten, Zeitumstellung, Zusammenfassung, Bündelung, Idempotenz,
 * Auswahl (zugewiesen / nicht zugewiesen / stumm) und Text der Mitteilung.
 */
import { describe, expect, it } from "vitest";

import {
  composeMessage,
  DEFAULT_PREFS,
  isQuiet,
  planReminders,
  quietEndAfter,
  relevance,
  sentKey,
  summaryTime,
  type PlanTask,
  type ReminderPrefs,
} from "@/lib/reminders/plan";

/** Berliner Wanduhrzeit → Zeitpunkt (Winter +1, Sommer +2 h). */
function berlin(iso: string): Date {
  const [d, t] = iso.split(" ");
  const guess = new Date(`${d}T${t}:00Z`);
  const off = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", timeZoneName: "shortOffset" }).formatToParts(guess).find((p) => p.type === "timeZoneName")!.value.replace("GMT", "") || 0);
  return new Date(guess.getTime() - off * 3600_000);
}

let n = 0;
function task(p: Partial<PlanTask> & { dueDate: string }): PlanTask {
  n++;
  return {
    id: `t${n}`,
    text: `Aufgabe ${n}`,
    dueTime: null,
    mine: true,
    unassigned: false,
    editorHere: true,
    placeKey: "p:proj",
    placeLabel: "Haus",
    href: `/projekte/haus/notizen/n#aufgabe-z${n}`,
    createdAt: new Date("2026-11-01T00:00:00Z"),
    dueRef: null,
    ...p,
  };
}

const prefs = (p: Partial<ReminderPrefs> = {}): ReminderPrefs => ({ ...DEFAULT_PREFS, mutedPlaces: [], ...p });

function plan(now: Date, tasks: PlanTask[], p = prefs(), sent: Set<string> = new Set()) {
  return planReminders({ now, prefs: p, tasks, sent });
}

/** Lauf und Vermerk wie in lib/reminders/run.ts. */
function runAndRecord(now: Date, tasks: PlanTask[], sent: Set<string>, p = prefs()) {
  const r = plan(now, tasks, p, sent);
  for (const c of r.claims) sent.add(sentKey(c.kind, c.key));
  return r;
}

describe("Aufgaben mit Uhrzeit", () => {
  const t = task({ dueDate: "2026-11-30", dueTime: "15:00" });
  it("30 Minuten Vorlauf (Standard), nicht früher", () => {
    expect(plan(berlin("2026-11-30 14:29"), [t]).items).toHaveLength(0);
    const r = plan(berlin("2026-11-30 14:30"), [t]);
    expect(r.items.map((i) => i.kind)).toEqual(["AT_TIME"]);
    expect(r.claims).toEqual([{ kind: "AT_TIME", key: `${t.id}|2026-11-30T15:00` }]);
  });
  it("einstellbarer Vorlauf", () => {
    expect(plan(berlin("2026-11-30 14:50"), [t], prefs({ leadMinutes: 0 })).items).toHaveLength(0);
    expect(plan(berlin("2026-11-30 15:00"), [t], prefs({ leadMinutes: 0 })).items).toHaveLength(1);
    expect(plan(berlin("2026-11-30 13:00"), [t], prefs({ leadMinutes: 120 })).items).toHaveLength(1);
  });
  it("idempotent: zweiter Lauf sendet nichts", () => {
    const sent = new Set<string>();
    expect(runAndRecord(berlin("2026-11-30 14:30"), [t], sent).items).toHaveLength(1);
    expect(runAndRecord(berlin("2026-11-30 14:35"), [t], sent).items).toHaveLength(0);
  });
  it("verpasst: bis 60 Minuten nach der Fälligkeit nachgeholt, danach nicht", () => {
    expect(plan(berlin("2026-11-30 15:59"), [t]).items).toHaveLength(1);
    expect(plan(berlin("2026-11-30 16:00"), [t]).items).toHaveLength(0);
  });
  it("erst nach der Fälligkeit geschrieben: keine Erinnerung", () => {
    const late = task({ dueDate: "2026-11-30", dueTime: "09:00", createdAt: berlin("2026-11-30 09:30") });
    expect(plan(berlin("2026-11-30 09:35"), [late]).items).toHaveLength(0);
  });
  it("Fälligkeit geändert: neue Erinnerung, alte entfällt", () => {
    const sent = new Set<string>();
    runAndRecord(berlin("2026-11-30 14:30"), [t], sent);
    const moved = { ...t, dueTime: "18:00" };
    expect(runAndRecord(berlin("2026-11-30 17:30"), [moved], sent).items).toHaveLength(1);
  });
  it("Vorlauf über Mitternacht", () => {
    const early = task({ dueDate: "2026-12-01", dueTime: "07:30" });
    expect(plan(berlin("2026-12-01 07:00"), [early]).items).toHaveLength(1);
    const mid = task({ dueDate: "2026-12-01", dueTime: "00:15" });
    expect(plan(berlin("2026-11-30 23:45"), [mid], prefs({ quietStart: "00:00", quietEnd: "00:00" })).items).toHaveLength(1);
  });
});

describe("Ruhezeiten", () => {
  it("22–07 Uhr: nachts still, über Mitternacht", () => {
    const p = prefs();
    expect(isQuiet(berlin("2026-11-30 21:59"), p)).toBe(false);
    expect(isQuiet(berlin("2026-11-30 22:00"), p)).toBe(true);
    expect(isQuiet(berlin("2026-12-01 03:00"), p)).toBe(true);
    expect(isQuiet(berlin("2026-12-01 07:00"), p)).toBe(false);
    expect(isQuiet(berlin("2026-12-01 03:00"), prefs({ quietStart: "07:00", quietEnd: "07:00" }))).toBe(false);
    expect(isQuiet(berlin("2026-12-01 13:30"), prefs({ quietStart: "13:00", quietEnd: "14:00" }))).toBe(true);
  });
  it("in der Ruhezeit nichts, danach gebündelt EINE Mitteilung", () => {
    const a = task({ dueDate: "2026-12-01", dueTime: "06:30", text: "Brötchen holen" });
    const b = task({ dueDate: "2026-12-01", dueTime: "06:45", text: "Auto umparken" });
    const quiet = plan(berlin("2026-12-01 06:10"), [a, b]);
    expect(quiet.quiet).toBe(true);
    expect(quiet.claims).toHaveLength(0);
    // 07:05: beide Zeitpunkte lagen in der Ruhezeit — nachgeholt bis 60 min nach deren Ende.
    const after = plan(berlin("2026-12-01 07:05"), [a, b]);
    expect(after.items).toHaveLength(2);
    const msg = composeMessage(after, prefs(), berlin("2026-12-01 07:05"))!;
    expect(msg.title).toBe("2 Erinnerungen");
    expect(msg.body).toContain("Brötchen holen");
    expect(msg.body).toContain("Auto umparken");
    expect(plan(berlin("2026-12-01 08:01"), [a]).items).toHaveLength(0);
  });
  it("Ende der Ruhezeit am nächsten Tag", () => {
    expect(quietEndAfter(berlin("2026-11-30 23:00"), prefs()).toISOString()).toBe(berlin("2026-12-01 07:00").toISOString());
    expect(quietEndAfter(berlin("2026-12-01 03:00"), prefs()).toISOString()).toBe(berlin("2026-12-01 07:00").toISOString());
  });
});

describe("Zusammenfassung am Morgen", () => {
  const today = "2026-11-30";
  const mineToday = task({ dueDate: today, text: "Müll rausbringen" });
  const mineTimed = task({ dueDate: today, dueTime: "18:00", text: "Elternabend" });
  const unassigned = task({ dueDate: today, mine: false, unassigned: true, text: "Fenster putzen" });
  const overdue = task({ dueDate: "2026-11-27", text: "Rechnung zahlen" });

  it("zur Erinnerungszeit EINE Mitteilung mit heute und neu überfällig", () => {
    expect(plan(berlin(`${today} 07:59`), [mineToday, unassigned, overdue]).summary).toBeNull();
    const r = plan(berlin(`${today} 08:00`), [mineToday, mineTimed, unassigned, overdue]);
    expect(r.summary).toMatchObject({ key: today, overdueTotal: 1 });
    expect(r.summary!.today.map((t) => t.text).sort()).toEqual(["Elternabend", "Fenster putzen", "Müll rausbringen"]);
    expect(r.summary!.newOverdue.map((t) => t.text)).toEqual(["Rechnung zahlen"]);
    expect(r.items).toHaveLength(0);
    const kinds = r.claims.map((c) => c.kind).sort();
    expect(kinds).toEqual(["DAY", "OVERDUE", "SUMMARY"]);
    const msg = composeMessage(r, prefs(), berlin(`${today} 08:00`))!;
    expect(msg.title).toBe("Aufgaben: 3 heute fällig, 1 überfällig");
    expect(msg.url).toBe("/#heute");
  });

  it("überfällig nur einmal; danach keine tägliche Mitteilung nur wegen Altem", () => {
    const sent = new Set<string>();
    expect(runAndRecord(berlin(`${today} 08:00`), [overdue], sent).summary).not.toBeNull();
    expect(runAndRecord(berlin(`${today} 08:05`), [overdue], sent).summary).toBeNull();
    // Nächster Tag: nur Altes → nichts.
    expect(runAndRecord(berlin("2026-12-01 08:00"), [overdue], sent).summary).toBeNull();
    // Nächster Tag mit etwas Neuem: Zusammenfassung nennt die Überfälligen mit.
    const r = runAndRecord(berlin("2026-12-01 08:00"), [overdue, task({ dueDate: "2026-12-01" })], sent);
    expect(r.summary).toMatchObject({ overdueTotal: 1, newOverdue: [] });
  });

  it("später am Tag dazugekommene Aufgabe für heute kommt einzeln", () => {
    const sent = new Set<string>();
    runAndRecord(berlin(`${today} 08:00`), [mineToday], sent);
    const fresh = task({ dueDate: today, text: "Paket abholen" });
    const r = runAndRecord(berlin(`${today} 12:00`), [mineToday, fresh], sent);
    expect(r.summary).toBeNull();
    expect(r.items.map((i) => i.task.text)).toEqual(["Paket abholen"]);
  });

  it("nur 3 Stunden nach der Erinnerungszeit (z. B. Push erst abends eingeschaltet)", () => {
    const r = plan(berlin(`${today} 11:01`), [mineToday, unassigned]);
    expect(r.summary).toBeNull();
    // Die eigene Aufgabe für heute kommt dann einzeln, die nicht zugewiesene nicht.
    expect(r.items.map((i) => i.task.text)).toEqual(["Müll rausbringen"]);
  });

  it("Erinnerungszeit in der Ruhezeit → zu deren Ende", () => {
    const p = prefs({ dailyTime: "06:00" });
    expect(summaryTime({ y: 2026, m: 11, d: 30 }, p).toISOString()).toBe(berlin(`${today} 07:00`).toISOString());
    expect(plan(berlin(`${today} 07:00`), [mineToday], p).summary).not.toBeNull();
  });

  it("ohne Fälliges keine Zusammenfassung", () => {
    expect(plan(berlin(`${today} 08:00`), [task({ dueDate: "2026-12-05" })]).summary).toBeNull();
  });
});

describe("Zeitumstellung", () => {
  const noQuiet = prefs({ quietStart: "00:00", quietEnd: "00:00" });
  it("Sommerzeit (28.3.2027): 03:30 Uhr mit 30 min Vorlauf = 01:00 UTC", () => {
    const t = task({ dueDate: "2027-03-28", dueTime: "03:30" });
    expect(plan(new Date("2027-03-28T00:59:00Z"), [t], noQuiet).items).toHaveLength(0);
    expect(plan(new Date("2027-03-28T01:00:00Z"), [t], noQuiet).items).toHaveLength(1);
  });
  it("Zusammenfassung 08:00 Ortszeit an beiden Umstellungstagen", () => {
    expect(summaryTime({ y: 2027, m: 3, d: 28 }, prefs()).toISOString()).toBe("2027-03-28T06:00:00.000Z");
    expect(summaryTime({ y: 2026, m: 10, d: 25 }, prefs()).toISOString()).toBe("2026-10-25T07:00:00.000Z");
    expect(summaryTime({ y: 2026, m: 10, d: 24 }, prefs()).toISOString()).toBe("2026-10-24T06:00:00.000Z");
  });
  it("Ruhezeit folgt der Ortszeit", () => {
    expect(isQuiet(new Date("2026-07-01T04:30:00Z"), prefs())).toBe(true); // 06:30 Sommerzeit
    expect(isQuiet(new Date("2026-07-01T05:00:00Z"), prefs())).toBe(false); // 07:00
    expect(isQuiet(new Date("2026-12-01T05:30:00Z"), prefs())).toBe(true); // 06:30 Winterzeit
  });
});

describe("Wer wird erinnert", () => {
  it("zugewiesen → einzeln; nicht zugewiesen → nur Zusammenfassung, nur als Bearbeiter, abschaltbar; stumm → nie", () => {
    const base = { mine: false, unassigned: false, editorHere: true, placeKey: "p:a" };
    expect(relevance({ ...base, mine: true }, prefs())).toBe("mine");
    expect(relevance(base, prefs())).toBeNull(); // jemand anderem zugewiesen
    expect(relevance({ ...base, unassigned: true }, prefs())).toBe("summary");
    expect(relevance({ ...base, unassigned: true, editorHere: false }, prefs())).toBeNull();
    expect(relevance({ ...base, unassigned: true }, prefs({ includeUnassigned: false }))).toBeNull();
    expect(relevance({ ...base, mine: true }, prefs({ mutedPlaces: ["p:a"] }))).toBeNull();
    expect(relevance({ ...base, mine: true }, prefs({ mutedPlaces: ["p:a"] }), { ignoreMute: true })).toBe("mine");
  });
  it("nicht zugewiesene Aufgabe mit Uhrzeit: keine Einzelmitteilung", () => {
    const t = task({ dueDate: "2026-11-30", dueTime: "15:00", mine: false, unassigned: true });
    expect(plan(berlin("2026-11-30 14:30"), [t]).items).toHaveLength(0);
  });
});

describe("Text der Mitteilung", () => {
  const t = task({ dueDate: "2026-11-30", dueTime: "15:00", text: "Zahnarzt   anrufen", placeLabel: "Familie › Gesundheit" });
  const now = berlin("2026-11-30 14:30");
  it("einzeln: Titel = Aufgabe, Text = wann und wo, Ziel = Zeile in der Notiz", () => {
    const msg = composeMessage(plan(now, [t]), prefs(), now)!;
    expect(msg).toEqual({ title: "Zahnarzt anrufen", body: "heute 15:00 Uhr · Familie › Gesundheit", url: t.href, tag: `db-aufgabe-${t.id}` });
  });
  it("Inhalt aus: neutral", () => {
    const msg = composeMessage(plan(now, [t]), prefs({ showContent: false }), now)!;
    expect(msg.title).toBe("Digital Brain");
    expect(msg.body).toBe("Du hast fällige Aufgaben.");
    expect(JSON.stringify(msg)).not.toContain("Zahnarzt");
  });
  it("nichts zu senden → null", () => {
    // 12:00: Zusammenfassung vorbei (Fenster bis 11:00), 15:00 Uhr noch nicht dran.
    expect(composeMessage(plan(berlin("2026-11-30 12:00"), [t]), prefs(), now)).toBeNull();
  });
});
