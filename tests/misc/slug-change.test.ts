import { describe, expect, it } from "vitest";

import { changedSlug, slugChangeEffects } from "@/lib/projects/slug-change";

describe("Kurzname ändern: Hinweis", () => {
  it("nur bei echter Änderung (leer = bleibt, Groß/Klein und Leerzeichen zählen nicht)", () => {
    expect(changedSlug("", "haus")).toBeNull();
    expect(changedSlug("  ", "haus")).toBeNull();
    expect(changedSlug(" Haus ", "haus")).toBeNull();
    expect(changedSlug("garten", "haus")).toBe("garten");
  });

  it("Projekt nennt die Zahl der Repos, Topic die unveränderten Clone-Adressen", () => {
    expect(slugChangeEffects("Projekt", 0)).not.toContain("Clone");
    expect(slugChangeEffects("Projekt", 1)).toContain("Clone-Adressen von 1 Repo ");
    expect(slugChangeEffects("Projekt", 3)).toContain("Clone-Adressen von 3 Repos");
    expect(slugChangeEffects("Topic")).toContain("Clone-Adressen der Repos bleiben gleich");
  });
});
