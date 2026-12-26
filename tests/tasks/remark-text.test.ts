/** Anmerkungen im Index-Text: Überschriften bleiben unter ihrer Aufgabe, der Weg zurück geht über den Überschriftenpfad. */
import { describe, expect, it } from "vitest";

import { chunkMarkdown } from "@/lib/rag/chunk";
import { nestHeadings, REMARKS_HEADING, remarkTaskOfHeading } from "@/lib/tasks/remark-text";

describe("Anmerkungen im Index-Text", () => {
  it("stuft Überschriften ab, nicht in Codeblöcken", () => {
    expect(nestHeadings("# A\n## B\n#### C\n#hash\n```\n# Kommentar\n```\n# D")).toBe("#### A\n##### B\n###### C\n#hash\n```\n# Kommentar\n```\n#### D");
  });

  it("Abschnitt → Wortlaut der Aufgabe", () => {
    const text = `# Notiz\n\nText\n\n## ${REMARKS_HEADING}\n\n### Zaun\n\n${nestHeadings("vorn\n\n# Material\n\nhinten")}\n`;
    expect(chunkMarkdown(text).map((c) => remarkTaskOfHeading(c.heading))).toEqual([null, "Zaun", "Zaun"]);
    expect(remarkTaskOfHeading(undefined)).toBeNull();
    expect(remarkTaskOfHeading([REMARKS_HEADING])).toBeNull();
  });
});
