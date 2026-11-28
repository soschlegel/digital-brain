import { readdir } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

import { describe, expect, it } from "vitest";

import { dataPath } from "@/lib/data-dir";
import { stageBlob } from "@/lib/content/storage";

describe("Abgebrochener Upload", () => {
  it("verwirft die temporäre Datei, wenn der Datenstrom mitten drin abbricht", async () => {
    const tmp = path.join(dataPath("files"), "tmp");
    const before = new Set(await readdir(tmp).catch(() => [] as string[]));
    let sent = 0;
    const source = new Readable({
      read() {
        sent++;
        if (sent < 3) this.push(Buffer.alloc(64 * 1024, 1));
        else this.destroy(Object.assign(new Error("aborted"), { code: "ECONNRESET" }));
      },
    });
    await expect(stageBlob(source)).rejects.toMatchObject({ code: "ECONNRESET" });
    const after = (await readdir(tmp)).filter((f) => !before.has(f));
    expect(after).toEqual([]);
  });
});
