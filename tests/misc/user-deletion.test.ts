import { describe, expect, it } from "vitest";

import { canDeleteUser } from "@/lib/access";
import type { Actor } from "@/lib/access/types";
import { describeFootprint, EMPTY_FOOTPRINT, FOOTPRINT_LABELS, userDeletionCheck } from "@/lib/users/deletion-rule";

describe("Regel „Nutzer löschbar?“", () => {
  const none = { isSelf: false, isLastActiveAdmin: false, footprint: EMPTY_FOOTPRINT };

  it("ohne Spuren löschbar", () => {
    expect(userDeletionCheck(none)).toEqual({ ok: true });
  });

  it("nie sich selbst, nie den letzten aktiven Admin — vor den Spuren geprüft", () => {
    expect(userDeletionCheck({ ...none, isSelf: true })).toMatchObject({ ok: false, reason: "self" });
    expect(userDeletionCheck({ ...none, isLastActiveAdmin: true })).toMatchObject({ ok: false, reason: "lastAdmin" });
    expect(userDeletionCheck({ ...none, isSelf: true, footprint: { ...EMPTY_FOOTPRINT, notes: 3 } })).toMatchObject({ reason: "self" });
  });

  it("jede einzelne Spur verhindert das Löschen und wird benannt", () => {
    for (const kind of Object.keys(FOOTPRINT_LABELS) as Array<keyof typeof FOOTPRINT_LABELS>) {
      const check = userDeletionCheck({ ...none, footprint: { ...EMPTY_FOOTPRINT, [kind]: 2 } });
      expect(check, kind).toMatchObject({ ok: false, reason: "content", traces: [`${FOOTPRINT_LABELS[kind]}: 2`] });
      if (!check.ok) expect(check.message).toContain("nur sperren möglich");
    }
  });

  it("beschreibt nur vorhandene Spuren, in fester Reihenfolge", () => {
    expect(describeFootprint(EMPTY_FOOTPRINT)).toEqual([]);
    expect(describeFootprint({ ...EMPTY_FOOTPRINT, auditLogs: 1, ownedProjects: 2 })).toEqual(["Projekte als Eigentümer: 2", `${FOOTPRINT_LABELS.auditLogs}: 1`]);
  });

  it("Recht: nur Admin über die Web-Sitzung, nie sich selbst, nie per API-Key", () => {
    const admin: Actor = { kind: "session", userId: "a", userRole: "ADMIN" };
    const user: Actor = { kind: "session", userId: "u", userRole: "USER" };
    const key: Actor = { kind: "apiKey", userId: "a", userRole: "ADMIN", apiKeyId: "k", scopes: [] };
    expect(canDeleteUser(admin, "x")).toBe(true);
    expect(canDeleteUser(admin, "a")).toBe(false);
    expect(canDeleteUser(user, "x")).toBe(false);
    expect(canDeleteUser(key, "x")).toBe(false);
  });
});
