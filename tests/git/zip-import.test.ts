/**
 * ZIP-Import: Prüfung der Pfade und Einträge (Traversal, Symlink,
 * verschlüsselt, Grenzen, ZIP-Bombe), Wurzelordner, und der Commit mit
 * vollständigem Ersatz des Baums gegen ein temporäres Bare-Repo (echtes git).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

import { afterAll, describe, expect, it } from "vitest";
import yazl from "yazl";

import { ConflictError, ValidationError } from "@/lib/errors";
import { gitText } from "@/lib/git/exec";
import { commitFilesAsTree, initBareRepo, resolveCommit } from "@/lib/git/repo-git";
import { assertNoPathConflicts, checkZipPath, openImportZip, singleRootFolder, ZIP_IMPORT_LIMITS, type ImportZip } from "@/lib/git/zip-import";

import { makeZip } from "../support/fixtures";

/** ZIP mit yazl (Unix-Rechte, Deflate). */
function yazlZip(entries: Array<{ name: string; data: string; mode?: number }>): Promise<Buffer> {
  const zip = new yazl.ZipFile();
  for (const e of entries) zip.addBuffer(Buffer.from(e.data), e.name, { mode: e.mode ?? 0o100644 });
  zip.end();
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    zip.outputStream.on("data", (c: Buffer) => chunks.push(c));
    zip.outputStream.on("end", () => resolve(Buffer.concat(chunks)));
    zip.outputStream.on("error", reject);
  });
}

/** Ein Eintrag mit frei gesetzten Kopfdaten (gefälschte Größe, Flags). */
function rawZip(e: { name: string; data: Buffer; method: number; uncompressedSize: number; crc: number; flags?: number }): Buffer {
  const nameBuf = Buffer.from(e.name, "utf8");
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(e.flags ?? 0, 6);
  local.writeUInt16LE(e.method, 8);
  local.writeUInt32LE(e.crc, 14);
  local.writeUInt32LE(e.data.length, 18);
  local.writeUInt32LE(e.uncompressedSize, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  const c = Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50, 0);
  c.writeUInt16LE(20, 4);
  c.writeUInt16LE(20, 6);
  c.writeUInt16LE(e.flags ?? 0, 8);
  c.writeUInt16LE(e.method, 10);
  c.writeUInt32LE(e.crc, 16);
  c.writeUInt32LE(e.data.length, 20);
  c.writeUInt32LE(e.uncompressedSize, 24);
  c.writeUInt16LE(nameBuf.length, 28);
  c.writeUInt32LE(0, 42);
  const central = Buffer.concat([c, nameBuf]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(30 + nameBuf.length + e.data.length, 16);
  return Buffer.concat([local, nameBuf, e.data, central, end]);
}

async function readAll(zip: ImportZip): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const f of zip.files) {
    const chunks: Buffer[] = [];
    for await (const c of await f.open()) chunks.push(c as Buffer);
    out[f.path] = Buffer.concat(chunks).toString("utf8");
  }
  return out;
}

describe("ZIP-Pfade", () => {
  it("lehnt Ausbrüche, absolute Pfade, Backslashes, Laufwerke und .git ab", () => {
    expect(checkZipPath("src/zcl_a.clas.abap")).toBe("src/zcl_a.clas.abap");
    expect(checkZipPath("src/")).toBeNull();
    for (const bad of ["../x", "a/../../x", "/etc/passwd", "C:/x", "c:x", "a\\b", "a/./b", "a//b", ".git/config", "x/.GIT/hooks/a", "x/.git./a", "git~1/config", "a\u0000b", "a\nb"]) {
      expect(() => checkZipPath(bad), bad).toThrow(ValidationError);
    }
    expect(checkZipPath(".gitignore")).toBe(".gitignore");
  });

  it("Wurzelordner nur bei genau einem gemeinsamen Ordner", () => {
    expect(singleRootFolder(["repo-main/a", "repo-main/src/b"])).toBe("repo-main");
    expect(singleRootFolder([".abapgit.xml", "src/a"])).toBeNull();
    expect(singleRootFolder(["a/x", "b/y"])).toBeNull();
    expect(singleRootFolder(["a"])).toBeNull();
  });

  it("Konflikte: doppelt, Datei und Ordner zugleich", () => {
    expect(() => assertNoPathConflicts(["a", "a"])).toThrow(/mehrfach/);
    expect(() => assertNoPathConflicts(["a", "a/b"])).toThrow(/zugleich Datei und Ordner/);
    expect(() => assertNoPathConflicts(["a/b", "a/c"])).not.toThrow();
  });
});

describe("ZIP öffnen und prüfen", () => {
  it("liest Dateien, entfernt den Wurzelordner, merkt ausführbare Dateien", async () => {
    const zip = await openImportZip(
      await yazlZip([
        { name: "demo-main/.abapgit.xml", data: "<x/>" },
        { name: "demo-main/src/zcl_a.clas.abap", data: "CLASS zcl_a DEFINITION." },
        { name: "demo-main/run.sh", data: "#!/bin/sh", mode: 0o100755 },
      ]),
    );
    expect(zip.strippedRoot).toBe("demo-main");
    expect(zip.files.map((f) => [f.path, f.executable])).toEqual([
      [".abapgit.xml", false],
      ["src/zcl_a.clas.abap", false],
      ["run.sh", true],
    ]);
    expect(await readAll(zip)).toMatchObject({ "src/zcl_a.clas.abap": "CLASS zcl_a DEFINITION." });
    zip.close();
  });

  it("lehnt Symlinks, Traversal, Backslash und Nicht-ZIP ab", async () => {
    await expect(openImportZip(await yazlZip([{ name: "link", data: "/etc/passwd", mode: 0o120777 }]))).rejects.toThrow(/symbolischen Link/);
    await expect(openImportZip(makeZip({ "../boese.txt": "x" }))).rejects.toThrow(/„\.\.“/);
    await expect(openImportZip(makeZip({ "a\\b.txt": "x" }))).rejects.toThrow(/Backslash/);
    await expect(openImportZip(makeZip({ ".git/config": "x" }))).rejects.toThrow(/\.git-Verzeichnis/);
    await expect(openImportZip(Buffer.from("kein zip"))).rejects.toThrow(/kein gültiges ZIP/);
    await expect(openImportZip(makeZip({ "leer/": "" }))).rejects.toThrow(/keine Dateien/);
  });

  it("lehnt verschlüsselte Einträge ab", async () => {
    // Klassische Verschlüsselung: 12 Bytes Kopf vor den Daten.
    const data = Buffer.concat([Buffer.alloc(12, 7), Buffer.from("geheim")]);
    await expect(openImportZip(rawZip({ name: "a.txt", data, method: 0, uncompressedSize: 6, crc: 0, flags: 1 }))).rejects.toThrow(/verschlüsselte/);
  });

  it("Grenzen: Größe des ZIPs, Zahl der Dateien, Summe und je Datei", async () => {
    const limits = { ...ZIP_IMPORT_LIMITS };
    const files = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`f${i}.txt`, "x".repeat(10)]));
    await expect(openImportZip(makeZip(files), { ...limits, maxFiles: 5 })).rejects.toThrow("Das ZIP enthält mehr als 5 Dateien.");
    await expect(openImportZip(makeZip(files), { ...limits, maxTotalBytes: 50 })).rejects.toThrow(/entpackt größer/);
    await expect(openImportZip(makeZip(files), { ...limits, maxFileBytes: 5 })).rejects.toThrow(/f0\.txt.*entpackt größer/);
    await expect(openImportZip(makeZip(files), { ...limits, maxZipBytes: 100 })).rejects.toThrow(/größer als/);
  });

  it("ZIP-Bombe: gefälschte Größe im Verzeichnis bricht beim Lesen ab", async () => {
    const big = Buffer.alloc(1024 * 1024, 0x41);
    const zip = await openImportZip(rawZip({ name: "bombe.txt", data: deflateRawSync(big), method: 8, uncompressedSize: 10, crc: crc32(big) }));
    expect(zip.files[0].size).toBe(10);
    await expect(readAll(zip)).rejects.toThrow();
    zip.close();
  });
});

describe("Commit aus ZIP (echtes git, temporäres Bare-Repo)", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "zip-import-test-"));
  const gitDir = path.join(dir, "repo.git");
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const ident = { name: "Erika Beispiel", email: "nutzer-1@digital-brain.invalid" };
  const committer = { name: "Digital Brain", email: "import@digital-brain.invalid" };

  async function tree(rev: string): Promise<string[]> {
    return (await gitText(["ls-tree", "-r", "--name-only", rev], { gitDir })).trim().split("\n").filter(Boolean);
  }

  it("legt den Branch an, ersetzt beim zweiten Import den ganzen Baum, erkennt unveränderten Inhalt", async () => {
    await initBareRepo(gitDir, "main");
    const first = await openImportZip(
      await yazlZip([
        { name: ".abapgit.xml", data: "<x/>" },
        { name: "src/zcl_demo_rechner.clas.abap", data: "CLASS zcl_demo_rechner DEFINITION.\n" },
        { name: "src/alt.prog.abap", data: "REPORT alt.\n" },
        { name: "src/mit Leerzeichen und ü.txt", data: "ok" },
      ]),
    );
    const r1 = await commitFilesAsTree(gitDir, { branch: "main", files: first.files, message: "ZIP-Import erst.zip", author: ident, committer, parent: null });
    first.close();
    expect(r1.changed).toBe(true);
    expect(await resolveCommit(gitDir, "main")).toBe(r1.commit);
    expect(await tree("main")).toEqual([".abapgit.xml", "src/alt.prog.abap", "src/mit Leerzeichen und ü.txt", "src/zcl_demo_rechner.clas.abap"]);
    const head = await gitText(["log", "-1", "--format=%an|%ae|%cn|%s", "main"], { gitDir });
    expect(head.trim()).toBe("Erika Beispiel|nutzer-1@digital-brain.invalid|Digital Brain|ZIP-Import erst.zip");

    const second = await openImportZip(
      await yazlZip([
        { name: ".abapgit.xml", data: "<x/>" },
        { name: "src/zcl_demo_rechner.clas.abap", data: "CLASS zcl_demo_rechner DEFINITION FINAL.\n" },
      ]),
    );
    const r2 = await commitFilesAsTree(gitDir, { branch: "main", files: second.files, message: "Zweiter Import", author: ident, committer, parent: r1.commit });
    expect(r2.changed).toBe(true);
    expect(await tree("main")).toEqual([".abapgit.xml", "src/zcl_demo_rechner.clas.abap"]);
    expect((await gitText(["rev-parse", "main~1"], { gitDir })).trim()).toBe(r1.commit);
    const diff = await gitText(["diff", "--name-status", `${r1.commit}`, `${r2.commit}`], { gitDir });
    expect(diff).toContain("D\tsrc/alt.prog.abap");
    expect(diff).toContain("M\tsrc/zcl_demo_rechner.clas.abap");

    // Gleicher Inhalt → kein neuer Commit.
    const r3 = await commitFilesAsTree(gitDir, { branch: "main", files: second.files, message: "nochmal", author: ident, committer, parent: r2.commit });
    second.close();
    expect(r3).toEqual({ commit: r2.commit, changed: false });
    // Keine temporären Refs übrig.
    expect((await gitText(["for-each-ref", "--format=%(refname)"], { gitDir })).trim()).toBe("refs/heads/main");
  });

  it("anderer Stand inzwischen → Konflikt, nichts überschrieben", async () => {
    const tip = await resolveCommit(gitDir, "main");
    const zip = await openImportZip(await yazlZip([{ name: "x.txt", data: "x" }]));
    const parent = (await gitText(["rev-parse", "main~1"], { gitDir })).trim();
    await expect(commitFilesAsTree(gitDir, { branch: "main", files: zip.files, message: "m", author: ident, committer, parent })).rejects.toBeInstanceOf(ConflictError);
    zip.close();
    expect(await resolveCommit(gitDir, "main")).toBe(tip);
  });

  it("ZIP-Bombe beim Streamen: kein Commit, Branch unverändert", async () => {
    const tip = await resolveCommit(gitDir, "main");
    const big = Buffer.alloc(256 * 1024, 0x42);
    const zip = await openImportZip(rawZip({ name: "bombe.txt", data: deflateRawSync(big), method: 8, uncompressedSize: 10, crc: crc32(big) }));
    await expect(commitFilesAsTree(gitDir, { branch: "main", files: zip.files, message: "m", author: ident, committer, parent: tip })).rejects.toThrow();
    zip.close();
    expect(await resolveCommit(gitDir, "main")).toBe(tip);
    expect((await gitText(["for-each-ref", "--format=%(refname)"], { gitDir })).trim()).toBe("refs/heads/main");
  });
});
