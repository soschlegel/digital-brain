import { describe, expect, it } from "vitest";

import { attachmentMarkdown, attachmentName, escapeLinkText, numberedName, stripOrphanPlaceholders, uploadPlaceholder } from "@/components/content/editor/attachments";

describe("Anhänge im Notiz-Editor", () => {
  it("Rasterbilder werden eingebettet, alles andere (auch SVG) verlinkt — immer über die interne Adresse", () => {
    expect(attachmentMarkdown("foto.png", "f1")).toBe("![foto.png](/api/files/f1/content)");
    // TIFF zeigt der Browser nicht an: Link statt kaputtem Bild.
    expect(attachmentMarkdown("fax.tif", "f3")).toBe("[fax.tif](/api/files/f3/content)");
    expect(attachmentMarkdown("Scan.JPEG", "f2")).toBe("![Scan.JPEG](/api/files/f2/content)");
    expect(attachmentMarkdown("plan.svg", "f3")).toBe("[plan.svg](/api/files/f3/content)");
    expect(attachmentMarkdown("bericht.pdf", "f4")).toBe("[bericht.pdf](/api/files/f4/content)");
  });

  it("Namen in eckigen Klammern werden entschärft", () => {
    expect(escapeLinkText("a[b]\\c\nd")).toBe("a\\[b\\]\\\\c d");
    expect(attachmentMarkdown("x].png", "id")).toBe("![x\\].png](/api/files/id/content)");
  });

  it("Bilder aus der Zwischenablage bekommen einen Zeitstempel, andere behalten ihren Namen", () => {
    const now = new Date(2026, 10, 28, 9, 5, 7);
    expect(attachmentName({ name: "image.png", type: "image/png" }, now)).toBe("Bild-2026-11-28-090507.png");
    expect(attachmentName({ name: "", type: "image/jpeg" }, now)).toBe("Bild-2026-11-28-090507.jpg");
    expect(attachmentName({ name: "Urlaub.jpg", type: "image/jpeg" }, now)).toBe("Urlaub.jpg");
    expect(attachmentName({ name: "a/b.txt", type: "text/plain" }, now)).toBe("a_b.txt");
  });

  it("Durchnummerieren bei gleichem Namen; Platzhalter eindeutig", () => {
    expect(numberedName("bild.png", 2)).toBe("bild (2).png");
    expect(numberedName("README", 3)).toBe("README (3)");
    expect(uploadPlaceholder("k1", "a.png")).not.toBe(uploadPlaceholder("k2", "a.png"));
  });
});

describe("Verwaiste Upload-Platzhalter", () => {
  it("werden entfernt (samt leerer Zeile), Namen gemeldet, anderer Text bleibt", () => {
    const text = ["# Titel", uploadPlaceholder("ab12cd", "bild [1].png"), "Text " + uploadPlaceholder("x9", "doc.pdf") + " danach", "![echt](/api/files/f1/content)", ""].join("\n");
    const res = stripOrphanPlaceholders(text);
    expect(res.removed).toEqual(["bild [1].png", "doc.pdf"]);
    expect(res.text).toBe(["# Titel", "Text  danach", "![echt](/api/files/f1/content)", ""].join("\n"));
  });

  it("lässt ähnlich aussehende, aber fremde Bilder stehen", () => {
    const text = "![Wird hochgeladen: x](https://example.org/a.png) ![Wird hochgeladen: y](upload:../evil)";
    expect(stripOrphanPlaceholders(text)).toEqual({ text, removed: [] });
  });
});
