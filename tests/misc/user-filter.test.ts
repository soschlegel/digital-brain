import { describe, expect, it } from "vitest";

import { matchesUserFilter, userSearchText } from "@/lib/users/filter";

describe("Filter der Nutzerliste", () => {
  const anna = { search: userSearchText({ email: "anna@example.org", name: "Anna Beispiel" }), status: "ACTIVE" as const };
  const ben = { search: userSearchText({ email: "ben@example.org", name: null }), status: "INVITED" as const };

  it("Suche über Name und E-Mail, ohne Groß/Klein, alle Wörter", () => {
    expect(matchesUserFilter(anna, "", "")).toBe(true);
    expect(matchesUserFilter(anna, "  BEISPIEL ", "")).toBe(true);
    expect(matchesUserFilter(anna, "anna example", "")).toBe(true);
    expect(matchesUserFilter(anna, "anna ben", "")).toBe(false);
    expect(matchesUserFilter(ben, "null", "")).toBe(false);
  });

  it("Status", () => {
    expect(matchesUserFilter(anna, "", "ACTIVE")).toBe(true);
    expect(matchesUserFilter(ben, "", "ACTIVE")).toBe(false);
    expect(matchesUserFilter(ben, "ben", "INVITED")).toBe(true);
  });
});
