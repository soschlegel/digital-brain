import { describe, expect, it } from "vitest";

import { assertSafeZipPath, cleanSegment, isPrecompressed, isWindowsReserved, MAX_SEGMENT_LENGTH, relativeHref, safeStem, ZipPathAllocator } from "@/lib/export/names";

describe("Dateinamen im Export", () => {
  it("bereinigt Pfadtrenner, Steuerzeichen, verbotene und unsichtbare Zeichen", () => {
    expect(cleanSegment("a/b\\c")).toBe("a_b_c");
    expect(cleanSegment("Zeile\neins\tzwei\u0000")).toBe("Zeile eins zwei");
    expect(cleanSegment('Frage? <ja> "nein" | a:b *')).toBe("Frage_ _ja_ _nein_ _ a_b _");
    // Richtungsumkehr („gpj.exe“ sähe aus wie „exe.jpg“) fällt weg.
    expect(cleanSegment("bild\u202Egpj.exe")).toBe("bildgpj.exe");
  });

  it("keine führenden Punkte, keine Punkte/Leerzeichen am Ende, nie leer", () => {
    expect(cleanSegment("..")).toBe("");
    expect(cleanSegment(".versteckt")).toBe("versteckt");
    expect(cleanSegment("ende. . ")).toBe("ende");
    expect(safeStem("..", "Notiz")).toBe("Notiz");
    expect(safeStem("   ", "Notiz")).toBe("Notiz");
    expect(safeStem("/", "Notiz")).toBe("_");
  });

  it("reservierte Windows-Namen, auch mit Endung", () => {
    expect(isWindowsReserved("CON")).toBe(true);
    expect(isWindowsReserved("nul.txt")).toBe(true);
    expect(isWindowsReserved("com1")).toBe(true);
    expect(isWindowsReserved("console")).toBe(false);
    expect(safeStem("con", "x")).toBe("_con");
    const a = new ZipPathAllocator();
    expect(a.file("notizen", "AUX", ".md", "Notiz")).toBe("notizen/_AUX.md");
    expect(a.fileFromName("dateien", "lpt1.txt")).toBe("dateien/_lpt1.txt");
  });

  it("begrenzt die Länge und behält die Endung", () => {
    const a = new ZipPathAllocator();
    const p = a.fileFromName("", `${"x".repeat(500)}.pdf`);
    expect(p.endsWith(".pdf")).toBe(true);
    expect(Array.from(p).length).toBeLessThanOrEqual(MAX_SEGMENT_LENGTH);
    // Mehrbyte-Zeichen werden nicht zerschnitten.
    const emoji = a.file("", "😀".repeat(300), ".md", "x");
    expect(Array.from(emoji).every((c) => c === "😀" || ".md".includes(c))).toBe(true);
  });

  it("Kollisionen ohne Rücksicht auf Groß-/Kleinschreibung und Normalform", () => {
    const a = new ZipPathAllocator();
    expect(a.file("n", "Plan", ".md", "x")).toBe("n/Plan.md");
    expect(a.file("n", "plan", ".md", "x")).toBe("n/plan (2).md");
    expect(a.file("n", "PLAN", ".md", "x")).toBe("n/PLAN (3).md");
    // „é“ zusammengesetzt (NFC) und zerlegt (NFD) sind derselbe Name.
    expect(a.file("n", "Caf\u00e9", ".md", "x")).toBe("n/Café.md");
    expect(a.file("n", "Cafe\u0301", ".md", "x")).toBe("n/Café (2).md");
    // Ein anderer Ordner ist ein eigener Namensraum.
    expect(a.file("m", "Plan", ".md", "x")).toBe("m/Plan.md");
  });

  it("Ordner und Dateien teilen sich den Namensraum; gleicher Ordner bleibt gleich", () => {
    const a = new ZipPathAllocator();
    expect(a.fileFromName("d", "bilder")).toBe("d/bilder");
    expect(a.dirPath("d", "Bilder/2026")).toBe("d/Bilder (2)/2026");
    expect(a.dirPath("d", "Bilder/2027")).toBe("d/Bilder (2)/2027");
    expect(a.dir("d", "Bilder")).toBe("d/Bilder (2)");
  });

  it("feste Namen werden vorab belegt", () => {
    const a = new ZipPathAllocator();
    a.reserve("", "README.md");
    expect(a.file("", "readme", ".md", "x")).toBe("readme (2).md");
    expect(a.reserveDir("", "topics")).toBe("topics");
    expect(a.reserveDir("", "topics")).toBe("topics");
  });

  it("gemeinsamer Stamm für Quelltext und Vorschau", () => {
    const a = new ZipPathAllocator();
    const first = a.stem("g", "Ablauf", [".mmd", ".png"], "Grafik");
    expect(first).toEqual({ ".mmd": "g/Ablauf.mmd", ".png": "g/Ablauf.png" });
    const second = a.stem("g", "ablauf", [".excalidraw", ".png"], "Grafik");
    expect(second).toEqual({ ".excalidraw": "g/ablauf (2).excalidraw", ".png": "g/ablauf (2).png" });
  });

  it("bösartige Titel und Ordner ergeben nie Pfade außerhalb des ZIP", () => {
    const evil = ["../../etc/passwd", "..\\..\\Windows\\system32", "/absolut", "C:\\boot.ini", "C:", "a/../../b", ".", "..", "\u0000", "./.", "...", "~/.ssh/id_rsa", "%2e%2e/x"];
    const a = new ZipPathAllocator();
    for (const t of evil) {
      const notePath = a.file("notizen", t, ".md", "Notiz");
      const filePath = a.fileFromName(a.dirPath("dateien", t), t);
      for (const p of [notePath, filePath]) {
        expect(() => assertSafeZipPath(p)).not.toThrow();
        expect(p.split("/").some((s) => s === ".." || s === "." || s === "")).toBe(false);
        expect(p).not.toMatch(/\\|:/);
      }
    }
  });

  it("assertSafeZipPath lehnt Ausbrüche ab", () => {
    for (const p of ["", "/a", "a/../b", "../a", "a\\b", "C:/x", "a//b", "a/./b", "a\u0001"]) expect(() => assertSafeZipPath(p)).toThrow();
    expect(() => assertSafeZipPath("topics/garten/notizen/Plan (2).md")).not.toThrow();
  });

  it("relative Verweise zwischen Dateien im ZIP", () => {
    expect(relativeHref("notizen/a.md", "dateien/b.png")).toBe("../dateien/b.png");
    expect(relativeHref("topics/t/notizen/a.md", "dateien/x/Bild 1 (2).png")).toBe("../../../dateien/x/Bild%201%20%282%29.png");
    expect(relativeHref("notizen/a.md", "notizen/b.md")).toBe("b.md");
    expect(relativeHref("aufgaben.md", "notizen/ä.md")).toBe("notizen/%C3%A4.md");
  });

  it("bereits komprimierte Formate werden nur gespeichert", () => {
    expect(isPrecompressed("foto.JPG")).toBe(true);
    expect(isPrecompressed("plan.pdf")).toBe(true);
    expect(isPrecompressed("notiz.md")).toBe(false);
    expect(isPrecompressed("ohne-endung")).toBe(false);
  });
});
