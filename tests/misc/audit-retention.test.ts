import { describe, expect, it, vi } from "vitest";

import { auditRetentionDays } from "@/lib/maintenance/audit-retention";

describe("AUDIT_RETENTION_DAYS", () => {
  it("leer = Standard 365 ohne Warnung; 0 = nie; gültige Werte gelten", () => {
    const warn = vi.fn();
    expect(auditRetentionDays("", warn)).toBe(365);
    expect(auditRetentionDays("  ", warn)).toBe(365);
    expect(auditRetentionDays("0", warn)).toBe(0);
    expect(auditRetentionDays(" 90 ", warn)).toBe(90);
    expect(auditRetentionDays("14", warn)).toBe(14);
    expect(warn).not.toHaveBeenCalled();
  });

  it("ungültig = Standard mit Warnung", () => {
    for (const v of ["abc", "-1", "1.5", "1e3", "90 Tage", "36501", "Infinity"]) {
      const warn = vi.fn();
      expect(auditRetentionDays(v, warn), v).toBe(365);
      expect(warn, v).toHaveBeenCalledTimes(1);
    }
  });

  it("kürzer als das Fenster von „Neues“ = 14 Tage mit Warnung", () => {
    const warn = vi.fn();
    expect(auditRetentionDays("3", warn)).toBe(14);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
