/**
 * Abschnitt „Ähnliches“ (components/content/similar.tsx): Beim Einstreamen
 * steht er kurz zweimal im Dokument und darf deshalb keine id tragen.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SimilarSection } from "@/components/content/similar";
import type { SimilarItem } from "@/lib/rag/similar";

describe("Abschnitt „Ähnliches“", () => {
  it("trägt keine id und verweist auf keine, hat aber einen Namen", () => {
    const item = { sourceType: "NOTE", sourceId: "n1", title: "Heizung", href: "/projekte/haus/notizen/n1", place: "Haus", archived: false, hidden: false } as SimilarItem;
    const html = renderToStaticMarkup(createElement(SimilarSection, { items: [item] }));
    expect(html).toContain("Heizung");
    expect(html).toContain('aria-label="Ähnliches"');
    expect(html).not.toMatch(/\s(?:id|aria-labelledby|aria-describedby)=/);
  });
});
