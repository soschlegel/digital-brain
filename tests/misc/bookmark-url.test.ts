import { describe, expect, it } from "vitest";

import { BOOKMARK_URL_MAX, bookmarkHost, BookmarkUrlError, normalizeBookmarkUrl, singleUrlIn, titleFromUrl, tryNormalizeBookmarkUrl } from "@/lib/bookmarks/url";

describe("Links: Adressen prüfen und normalisieren", () => {
  it("normalisiert Schema und Host, behält Pfad, Abfrage und Fragment", () => {
    expect(normalizeBookmarkUrl("  HTTPS://Example.ORG:443/Docs/Seite?a=1#Kapitel-2 ")).toBe("https://example.org/Docs/Seite?a=1#Kapitel-2");
    expect(normalizeBookmarkUrl("http://example.org")).toBe("http://example.org/");
    expect(normalizeBookmarkUrl("https://bücher.example/")).toBe("https://xn--bcher-kva.example/");
    expect(normalizeBookmarkUrl("https://example.org/a b".replace(" ", "%20"))).toBe("https://example.org/a%20b");
  });

  it("ohne Schema: https:// bei Host mit Pfad, sonst abgelehnt", () => {
    expect(normalizeBookmarkUrl("example.org/wiki")).toBe("https://example.org/wiki");
    expect(normalizeBookmarkUrl("example.org:8080/x")).toBe("https://example.org:8080/x");
    expect(() => normalizeBookmarkUrl("nur text")).toThrow(BookmarkUrlError);
    expect(() => normalizeBookmarkUrl("//example.org/x")).toThrow(BookmarkUrlError);
    expect(() => normalizeBookmarkUrl("localhost:3000")).toThrow(BookmarkUrlError);
  });

  it("lehnt gefährliche Schemata, Zugangsdaten, Steuerzeichen und Überlänge ab", () => {
    for (const bad of [
      "javascript:alert(1)",
      "JavaScript:alert(document.cookie)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "ftp://example.org/datei",
      "mailto:jemand@example.org",
      "blob:https://example.org/uuid",
      "https://nutzer:geheim@example.org/",
      "https://nutzer@example.org/",
      "https://example.org/a\nb",
      "https://example.org/\u0000",
      "https://exa mple.org/",
      "",
      "   ",
      `https://example.org/${"a".repeat(BOOKMARK_URL_MAX)}`,
    ]) {
      expect(() => normalizeBookmarkUrl(bad), bad).toThrow(BookmarkUrlError);
      expect(tryNormalizeBookmarkUrl(bad), bad).toBeNull();
    }
  });

  it("Titel aus Host und Pfad, Host ohne www.", () => {
    expect(titleFromUrl("https://www.example.org/docs/start/")).toBe("example.org/docs/start");
    expect(titleFromUrl("https://example.org/")).toBe("example.org");
    expect(titleFromUrl("https://example.org/%C3%BCber")).toBe("example.org/über");
    expect(titleFromUrl(`https://example.org/${"x".repeat(300)}`).length).toBe(200);
    expect(bookmarkHost("https://www.example.org:8443/x")).toBe("example.org:8443");
  });

  it("erkennt, wenn ein Text genau eine Adresse ist", () => {
    expect(singleUrlIn("  https://example.org/artikel  ")).toBe("https://example.org/artikel");
    expect(singleUrlIn("Lies das: https://example.org/artikel")).toBeNull();
    expect(singleUrlIn("https://example.org/a https://example.org/b")).toBeNull();
    expect(singleUrlIn("example.org/ohne-schema")).toBeNull();
    expect(singleUrlIn("javascript:alert(1)")).toBeNull();
  });
});
