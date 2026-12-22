import { describe, expect, it } from "vitest";

import { formatBytes } from "@/lib/format-bytes";

describe("formatBytes (deutsche Schreibweise)", () => {
  it("Komma statt Punkt, glatte Werte ohne „,0“", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1023)).toBe("1023 B");
    expect(formatBytes(1536)).toBe("1,5 KB");
    expect(formatBytes(100 * 1024 * 1024)).toBe("100 MB");
    expect(formatBytes(2 * 1024 ** 3)).toBe("2 GB");
    expect(formatBytes(1.25 * 1024 ** 2)).toBe("1,3 MB");
  });

  it("Tausenderpunkt nur, wo er hingehört; nie „1.024 KB“", () => {
    expect(formatBytes(1024 * 1024 - 1)).toBe("1 MB");
    expect(formatBytes(5 * 1024 ** 4)).toBe("5 TB");
  });
});
