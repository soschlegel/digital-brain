import { describe, expect, it } from "vitest";

import { calendarEventSchema, eventApiTimes, googleCalendarUrl, icsFile, icsFileName, type CalendarEventInput } from "@/lib/calendar/event";

const ev = (e: CalendarEventInput) => calendarEventSchema.parse(e);

describe("Google-Kalender-Link", () => {
  it("ganztägig: Datum mit exklusivem Folgetag, ohne ctz", () => {
    const u = new URL(googleCalendarUrl(ev({ title: "Besuch Eltern", date: "2026-11-30", allDay: true, description: "Notiz: https://brain.example.de/x" })));
    expect(u.origin + u.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(u.searchParams.get("action")).toBe("TEMPLATE");
    expect(u.searchParams.get("text")).toBe("Besuch Eltern");
    expect(u.searchParams.get("dates")).toBe("20261130/20261201");
    expect(u.searchParams.get("details")).toBe("Notiz: https://brain.example.de/x");
    expect(u.searchParams.has("ctz")).toBe(false);
  });

  it("mit Uhrzeit: Ortszeit ohne Z plus ctz=Europe/Berlin", () => {
    const u = new URL(googleCalendarUrl(ev({ title: "Zahnarzt & Co", date: "2026-11-30", allDay: false, startTime: "15:30", durationMinutes: 90 })));
    expect(u.searchParams.get("dates")).toBe("20261130T153000/20261130T170000");
    expect(u.searchParams.get("ctz")).toBe("Europe/Berlin");
    expect(u.searchParams.get("text")).toBe("Zahnarzt & Co");
    expect(u.searchParams.has("details")).toBe(false);
  });

  it("über Mitternacht und Jahreswechsel", () => {
    const u = new URL(googleCalendarUrl(ev({ title: "Silvester", date: "2026-12-31", allDay: false, startTime: "23:00", durationMinutes: 120 })));
    expect(u.searchParams.get("dates")).toBe("20261231T230000/20270101T010000");
  });

  it("Eingaben werden geprüft", () => {
    expect(() => ev({ title: "", date: "2026-11-30", allDay: true })).toThrow();
    expect(() => ev({ title: "x", date: "2026-02-30", allDay: true })).toThrow();
    expect(() => ev({ title: "x", date: "2026-11-30", allDay: false })).toThrow(/Uhrzeit/);
    expect(() => ev({ title: "x", date: "2026-11-30", allDay: false, startTime: "25:00" })).toThrow();
  });
});

describe(".ics", () => {
  const now = new Date("2026-11-29T12:00:00Z");

  it("Winterzeit: 15:30 Berlin = 14:30 UTC; Felder maskiert; CRLF", () => {
    const text = icsFile(ev({ title: "Treffen; Café, Büro", date: "2026-11-30", allDay: false, startTime: "15:30", description: "Zeile 1\nZeile 2" }), {
      uid: "abc@digital-brain",
      now,
      url: "https://brain.example.de/n",
    });
    expect(text).toContain("DTSTART:20261130T143000Z\r\n");
    expect(text).toContain("DTEND:20261130T153000Z\r\n");
    expect(text).toContain("SUMMARY:Treffen\\; Café\\, Büro\r\n");
    expect(text).toContain("DESCRIPTION:Zeile 1\\nZeile 2\r\n");
    expect(text).toContain("DTSTAMP:20261129T120000Z");
    expect(text).toContain("URL:https://brain.example.de/n");
    expect(text.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(text.replace(/\r\n/g, "")).not.toContain("\n");
  });

  it("Sommerzeit: 10:00 Berlin = 08:00 UTC; Tag der Umstellung", () => {
    expect(icsFile(ev({ title: "x", date: "2026-07-01", allDay: false, startTime: "10:00" }), { uid: "u", now })).toContain("DTSTART:20260701T080000Z");
    // 29.3.2026: 01:30 noch Winterzeit, Ende 02:30 fällt in die Lücke → 03:30 Sommerzeit = 01:30 UTC.
    const t = icsFile(ev({ title: "x", date: "2026-03-29", allDay: false, startTime: "01:30", durationMinutes: 60 }), { uid: "u", now });
    expect(t).toContain("DTSTART:20260329T003000Z");
    expect(t).toContain("DTEND:20260329T013000Z");
  });

  it("ganztägig als VALUE=DATE mit exklusivem Ende", () => {
    const t = icsFile(ev({ title: "x", date: "2028-02-28", allDay: true }), { uid: "u", now });
    expect(t).toContain("DTSTART;VALUE=DATE:20280228\r\n");
    expect(t).toContain("DTEND;VALUE=DATE:20280229\r\n");
  });

  it("lange Zeilen werden auf 75 Bytes gefaltet (UTF-8 bleibt ganz)", () => {
    const t = icsFile(ev({ title: "Ä".repeat(100), date: "2026-11-30", allDay: true }), { uid: "u", now });
    for (const line of t.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    const unfolded = t.replace(/\r\n /g, "");
    expect(unfolded).toContain(`SUMMARY:${"Ä".repeat(100)}`);
  });

  it("Dateiname und API-Zeiten", () => {
    expect(icsFileName({ title: 'Besuch "Eltern"/Oma', date: "2026-11-30" })).toBe("2026-11-30 Besuch Eltern Oma.ics");
    expect(eventApiTimes(ev({ title: "x", date: "2026-11-30", allDay: true }))).toEqual({ start: { date: "2026-11-30" }, end: { date: "2026-12-01" } });
    expect(eventApiTimes(ev({ title: "x", date: "2026-11-30", allDay: false, startTime: "09:05", durationMinutes: 30 }))).toEqual({
      start: { dateTime: "2026-11-30T09:05:00", timeZone: "Europe/Berlin" },
      end: { dateTime: "2026-11-30T09:35:00", timeZone: "Europe/Berlin" },
    });
  });
});
