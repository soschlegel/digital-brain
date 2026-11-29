import { describe, expect, it } from "vitest";

import { filterMentionSuggestions, mentionQueryBefore, mentionSuggestions, mentionToken } from "@/lib/tasks/mention-suggest";
import { extractMentions, resolveMentions } from "@/lib/tasks/parse";

const members = [
  { id: "1", name: "Bea Beispiel", email: "bea@example.org" },
  { id: "2", name: "Ben Muster", email: "ben.m@example.org" },
  { id: "3", name: "Ben Nachbar", email: "nachbar+post@example.org" },
  { id: "4", name: null, email: "carla@example.org" },
  { id: "5", name: "Zoë Ångström", email: "z@example.org" },
];

describe("@-Vorschläge im Editor", () => {
  it("wählt ein Wort, das der Parser genau dieser Person zuordnet", () => {
    expect(mentionToken(members[0], members)).toBe("Bea");
    // „Ben“ ist doppelt → Name ohne Leerzeichen
    expect(mentionToken(members[1], members)).toBe("BenMuster");
    expect(mentionToken(members[2], members)).toBe("BenNachbar");
    expect(mentionToken(members[3], members)).toBe("carla");
    expect(mentionToken(members[4], members)).toBe("Zoë");
    for (const s of mentionSuggestions(members)) {
      expect(extractMentions(`- [ ] Aufgabe @${s.token} bis morgen`)).toEqual([s.token]);
      expect(resolveMentions([s.token], members)).toEqual([s.id]);
    }
  });

  it("lässt weg, wer sich nicht eindeutig benennen lässt", () => {
    const twins = [
      { id: "a", name: "Max", email: "max@example.org" },
      { id: "b", name: "Max", email: "max@example.net" },
    ];
    expect(mentionSuggestions(twins)).toEqual([]);
  });

  it("Anzeige: Name, sonst Teil der E-Mail", () => {
    expect(mentionSuggestions(members).map((s) => s.label)).toEqual(["Bea Beispiel", "Ben Muster", "Ben Nachbar", "carla", "Zoë Ångström"]);
  });

  it("filtert nach Wortanfang, ohne Groß/Klein und Akzente", () => {
    const all = mentionSuggestions(members);
    expect(filterMentionSuggestions(all, "").length).toBe(5);
    expect(filterMentionSuggestions(all, "be").map((s) => s.id)).toEqual(["1", "2", "3"]);
    expect(filterMentionSuggestions(all, "nach").map((s) => s.id)).toEqual(["3"]);
    expect(filterMentionSuggestions(all, "ang").map((s) => s.id)).toEqual(["5"]);
    expect(filterMentionSuggestions(all, "x")).toEqual([]);
  });

  it("erkennt ein begonnenes @Wort vor dem Cursor, aber keine E-Mail-Adresse", () => {
    expect(mentionQueryBefore("- [ ] Milch @")).toEqual({ from: 12, typed: "" });
    expect(mentionQueryBefore("- [ ] Milch @Be")).toEqual({ from: 12, typed: "Be" });
    expect(mentionQueryBefore("@Bea")).toEqual({ from: 0, typed: "Bea" });
    expect(mentionQueryBefore("mail an bea@exam")).toBeNull();
    expect(mentionQueryBefore("- [ ] @Bea erledigt")).toBeNull();
  });
});
