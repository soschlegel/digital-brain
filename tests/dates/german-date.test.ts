import { describe, expect, it } from "vitest";

import { formatGermanDate, zonedDate } from "@/lib/dates/zone";

describe("formatGermanDate", () => {
  it("TT.MM.JJJJ mit führender Null", () => {
    expect(formatGermanDate({ y: 2026, m: 12, d: 22 })).toBe("22.12.2026");
    expect(formatGermanDate({ y: 2027, m: 1, d: 5 })).toBe("05.01.2027");
  });

  it("Tag in Berliner Zeit, nicht in UTC (kurz vor Mitternacht UTC ist in Berlin schon morgen)", () => {
    expect(formatGermanDate(zonedDate(new Date("2026-12-21T23:30:00Z")))).toBe("22.12.2026");
  });
});
