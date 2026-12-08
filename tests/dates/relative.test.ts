import { describe, expect, it } from "vitest";

import { relativeTime } from "@/lib/dates/relative";

// 3.12.2026, 14:00 in Berlin (UTC+1).
const now = new Date("2026-12-03T13:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const MIN = 60_000;
const H = 60 * MIN;

describe("relativeTime", () => {
  it("Minuten und Stunden am selben Tag", () => {
    expect(relativeTime(ago(20_000), now)).toBe("gerade eben");
    expect(relativeTime(ago(5 * MIN), now)).toBe("vor 5 Min.");
    expect(relativeTime(ago(59 * MIN), now)).toBe("vor 59 Min.");
    expect(relativeTime(ago(2 * H + 10 * MIN), now)).toBe("vor 2 Std.");
  });

  it("gestern und Tage nach Kalendertagen in Berlin", () => {
    // 2.12., 23:30 Berlin → gestern, obwohl erst 14,5 Stunden her
    expect(relativeTime(new Date("2026-12-02T22:30:00Z"), now)).toBe("gestern");
    expect(relativeTime(new Date("2026-12-01T08:00:00Z"), now)).toBe("vor 2 Tagen");
    expect(relativeTime(new Date("2026-11-27T08:00:00Z"), now)).toBe("vor 6 Tagen");
  });

  it("ab einer Woche und in der Zukunft das Datum", () => {
    expect(relativeTime(new Date("2026-11-26T08:00:00Z"), now)).toBe("26.11.2026");
    expect(relativeTime(new Date("2026-12-04T08:00:00Z"), now)).toBe("4.12.2026");
  });
});
