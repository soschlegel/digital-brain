import { describe, expect, it } from "vitest";

import { mailRef, parseMailRef } from "@/lib/mail/folders";
import { mailImportInput } from "@/lib/mail/import";

describe("Eingabe der Mail-Übernahme", () => {
  it("nimmt Kennungen mit langen Ordner- bzw. Labelnamen an", () => {
    // Gmail-Label mit Unterlabel und Umlauten: base64url macht daraus deutlich mehr als 40 Zeichen.
    const ref = mailRef("cmx81927x000eqd07h0gsvqf9", "Brain/Immobilien/Gartenstraße 2+4 – Versicherung", "1712345678", 48213);
    expect(ref.length).toBeGreaterThan(40);
    expect(parseMailRef(ref)).not.toBeNull();
    const parsed = mailImportInput.safeParse({ ref, target: "p:abc", title: "", attachments: [0, 1, 2] });
    expect(parsed.success).toBe(true);
  });

  it("lehnt überlange Kennungen mit deutscher Meldung ab", () => {
    const parsed = mailImportInput.safeParse({ ref: "a".repeat(2000), target: "p:abc" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(parsed.error.issues[0]?.message).toContain("Kennung der E-Mail");
  });
});
