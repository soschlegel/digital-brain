/**
 * Commit einzelner Dateien (MCP commit_repo_files): reine Prüfung der Pfade
 * (dieselben Regeln wie beim ZIP-Import), Grenzen, base64, Abgleich mit dem
 * bestehenden Baum, fast-import-Strom — und der Ändern-Modus von
 * commitFilesAsTree gegen ein temporäres Bare-Repo (echtes git).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";

import { afterAll, describe, expect, it } from "vitest";

import { ConflictError, ValidationError } from "@/lib/errors";
import {
  checkCommitPath,
  checkDeletePaths,
  commitMessageWithTrailer,
  decodeBase64Strict,
  decodeCommitFiles,
  planCommit,
  REPO_COMMIT_LIMITS,
  type ExistingEntry,
} from "@/lib/git/commit-plan";
import { gitText } from "@/lib/git/exec";
import { commitFilesAsTree, fastImportCommitCommands, initBareRepo, listAllFiles } from "@/lib/git/repo-git";

const blob = (p: string, mode = "100644"): ExistingEntry => ({ path: p, type: "blob", mode });

describe("Pfade wie beim ZIP-Import", () => {
  it("lehnt Ausbrüche, .git, absolute Pfade, Backslash, Steuerzeichen und Ordner ab", () => {
    expect(checkCommitPath("src/index.ts")).toBe("src/index.ts");
    expect(checkCommitPath(".gitignore")).toBe(".gitignore");
    for (const bad of ["../x", "a/../../x", "./a", ".git/config", "a/.GIT/x", "git~1/x", "/etc/passwd", "C:/x", "a\\b", "a\u0000b", "a\nb", "a//b", "ordner/", ""]) {
      expect(() => checkCommitPath(bad), JSON.stringify(bad)).toThrow(ValidationError);
    }
    expect(() => checkCommitPath("x".repeat(REPO_COMMIT_LIMITS.maxPathChars + 1))).toThrow(/länger/);
  });

  it("doppelte Löschungen und Grenzen", () => {
    expect(() => checkDeletePaths(["a", "a"])).toThrow(/mehrfach/);
    expect(() => checkDeletePaths(Array.from({ length: REPO_COMMIT_LIMITS.maxDeletes + 1 }, (_, i) => `f${i}`))).toThrow(/Höchstens/);
  });
});

describe("Inhalte dekodieren und Grenzen", () => {
  it("utf8 und strenges base64", () => {
    const [t, b] = decodeCommitFiles([
      { path: "a.txt", content: "Grüße\n" },
      { path: "bild.bin", content: Buffer.from([0, 1, 2, 255]).toString("base64"), encoding: "base64" },
    ]);
    expect(t.data.toString("utf8")).toBe("Grüße\n");
    expect([...b.data]).toEqual([0, 1, 2, 255]);
    expect(decodeBase64Strict("AAEC\n/w==", "x").length).toBe(4);
    // falsche Länge, „=“ mitten drin, fremde Zeichen, nicht kanonisch
    for (const bad of ["AAE", "AA=A", "@@@@", "AAF="]) {
      expect(() => decodeBase64Strict(bad, "x"), bad).toThrow(/base64/);
    }
  });

  it("Datei-, Gesamt- und Anzahlgrenze", () => {
    const limits = { ...REPO_COMMIT_LIMITS, maxFileBytes: 10, maxTotalBytes: 15, maxFiles: 2 };
    expect(() => decodeCommitFiles([{ path: "a", content: "x".repeat(11) }], limits)).toThrow(/größer als/);
    expect(() => decodeCommitFiles([{ path: "a", content: "x".repeat(10) }, { path: "b", content: "x".repeat(6) }], limits)).toThrow(/zusammen/);
    expect(() => decodeCommitFiles([{ path: "a", content: "" }, { path: "b", content: "" }, { path: "c", content: "" }], limits)).toThrow(/Höchstens 2/);
  });
});

describe("Abgleich mit dem bestehenden Baum", () => {
  const existing = [blob("README.md"), blob("src/a.ts"), blob("src/lib/b.ts"), blob("run.sh", "100755"), { path: "vendor/sub", type: "commit", mode: "160000" } as ExistingEntry];
  const file = (p: string, executable?: boolean) => ({ path: p, data: Buffer.from("x"), executable });

  it("erlaubt Anlegen, Ersetzen, Löschen; behält ausführbar", () => {
    const plan = planCommit({ files: [file("src/neu.ts"), file("run.sh"), file("README.md", true)], deletes: ["src/lib/b.ts"], existing });
    expect(plan.files.map((f) => [f.path, f.executable])).toEqual([
      ["src/neu.ts", false],
      ["run.sh", true],
      ["README.md", true],
    ]);
    expect(plan.deletes).toEqual(["src/lib/b.ts"]);
  });

  it("lehnt Datei-vs-Ordner, Submodule, Fehlendes und Widersprüche ab", () => {
    expect(() => planCommit({ files: [file("src")], deletes: [], existing })).toThrow(/Ordner/);
    expect(() => planCommit({ files: [file("README.md/x")], deletes: [], existing })).toThrow(/eine Datei/);
    expect(() => planCommit({ files: [file("vendor/sub")], deletes: [], existing })).toThrow(/Submodul/);
    expect(() => planCommit({ files: [], deletes: ["vendor/sub"], existing })).toThrow(/Submodul/);
    expect(() => planCommit({ files: [], deletes: ["src"], existing })).toThrow(/Ordner/);
    expect(() => planCommit({ files: [], deletes: ["gibtsnicht.txt"], existing })).toThrow(/gibt es im Branch nicht/);
    expect(() => planCommit({ files: [file("a"), file("a")], deletes: [], existing })).toThrow(/mehrfach/);
    expect(() => planCommit({ files: [file("a"), file("a/b")], deletes: [], existing })).toThrow(/zugleich Datei und Ordner/);
    expect(() => planCommit({ files: [file("README.md")], deletes: ["README.md"], existing })).toThrow(/zugleich geschrieben und gelöscht/);
    expect(() => planCommit({ files: [], deletes: [], existing })).toThrow(/Nichts zu tun/);
  });

  it("nach dem Löschen einer Datei darf ein gleichnamiger Ordner entstehen (und umgekehrt der letzte Inhalt eines Ordners weichen)", () => {
    expect(() => planCommit({ files: [file("README.md/neu.md")], deletes: ["README.md"], existing })).not.toThrow();
    expect(() => planCommit({ files: [file("src/lib")], deletes: ["src/lib/b.ts"], existing })).not.toThrow();
  });
});

describe("fast-import-Strom", () => {
  const base = { ref: "refs/x", author: "A <a@x> 1 +0000", committer: "C <c@x> 1 +0000", message: "Nachricht" };
  it("Ändern: setzt auf dem Elternteil auf, nur D/M-Zeilen, kein deleteall, Pfade quotiert", () => {
    const s = fastImportCommitCommands({
      ...base,
      parent: "a".repeat(40),
      keepOtherFiles: true,
      files: [{ path: 'a "b".txt', executable: false }, { path: "run.sh", executable: true }],
      deletes: ["alt\\x"],
    });
    expect(s).not.toContain("deleteall");
    expect(s).toContain(`from ${"a".repeat(40)}\n`);
    expect(s).toContain('D "alt\\\\x"\n');
    expect(s).toContain('M 100644 :1 "a \\"b\\".txt"\n');
    expect(s).toContain('M 100755 :2 "run.sh"\n');
    expect(s).toContain("data 10\nNachricht\n");
    expect(s.endsWith("\ndone\n")).toBe(true);
  });
  it("Ersetzen (ZIP): deleteall", () => {
    expect(fastImportCommitCommands({ ...base, parent: null, files: [{ path: "a", executable: false }] })).toContain("deleteall\nM 100644 :1");
  });
  it("Trailer nennt Key-Namen und Präfix, ohne Steuerzeichen", () => {
    expect(commitMessageWithTrailer("  Titel\r\n\r\nText ", { name: "Mein\nKey", prefix: "dbk_0123456789ab" })).toBe(
      "Titel\n\nText\n\nDigital-Brain-API-Key: Mein Key (dbk_0123456789ab)",
    );
    expect(commitMessageWithTrailer("Titel", null)).toBe("Titel");
  });
});

describe("Ändern-Modus gegen ein Bare-Repo (echtes git)", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "commit-plan-test-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const ident = { name: "Test", email: "t@digital-brain.invalid" };
  const src = (p: string, text: string, executable = false) => {
    const data = Buffer.from(text);
    return { path: p, size: data.length, executable, open: async () => Readable.from([data]) };
  };

  it("ändert nur genannte Pfade, erkennt Unverändertes, schützt vor parallelen Änderungen, legt Branches an", async () => {
    const gitDir = path.join(dir, "r.git");
    await initBareRepo(gitDir, "main");
    const c1 = await commitFilesAsTree(gitDir, {
      branch: "main",
      files: [src("a.txt", "A"), src("b/c.txt", "C"), src("d.txt", "D")],
      keepOtherFiles: true,
      message: "erst",
      author: ident,
      committer: ident,
      parent: null,
    });
    expect(c1.changed).toBe(true);

    const c2 = await commitFilesAsTree(gitDir, {
      branch: "main",
      files: [src("a.txt", "A2"), src("neu/x.sh", "#!/bin/sh", true)],
      deletes: ["d.txt"],
      keepOtherFiles: true,
      message: "zweit",
      author: ident,
      committer: ident,
      parent: c1.commit,
    });
    expect(c2.changed).toBe(true);
    const files = await listAllFiles(gitDir, c2.commit);
    expect(files.map((f) => `${f.mode} ${f.path}`).sort()).toEqual(["100644 a.txt", "100644 b/c.txt", "100755 neu/x.sh"]);
    expect(await gitText(["cat-file", "blob", `${c2.commit}:a.txt`], { gitDir })).toBe("A2");
    expect((await gitText(["rev-parse", `${c2.commit}^`], { gitDir })).trim()).toBe(c1.commit);

    // Gleicher Inhalt → kein Commit.
    const same = await commitFilesAsTree(gitDir, { branch: "main", files: [src("a.txt", "A2")], keepOtherFiles: true, message: "m", author: ident, committer: ident, parent: c2.commit });
    expect(same).toEqual({ commit: c2.commit, changed: false });

    // Veralteter erwarteter Stand (inzwischen c2) → Konflikt, Branch unverändert.
    await expect(
      commitFilesAsTree(gitDir, { branch: "main", files: [src("a.txt", "X")], keepOtherFiles: true, message: "m", author: ident, committer: ident, parent: c1.commit }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect((await gitText(["rev-parse", "refs/heads/main"], { gitDir })).trim()).toBe(c2.commit);

    // Neuer Branch auf c1: Elternteil c1, erwarteter Altwert „nicht vorhanden“.
    const f = await commitFilesAsTree(gitDir, {
      branch: "feature/x",
      files: [src("f.txt", "F")],
      keepOtherFiles: true,
      message: "feature",
      author: ident,
      committer: ident,
      parent: c1.commit,
      expectedOld: null,
    });
    expect((await listAllFiles(gitDir, f.commit)).map((e) => e.path).sort()).toEqual(["a.txt", "b/c.txt", "d.txt", "f.txt"]);
    // Gibt es den Branch inzwischen, scheitert ein zweites „Anlegen“.
    await expect(
      commitFilesAsTree(gitDir, { branch: "feature/x", files: [src("g.txt", "G")], keepOtherFiles: true, message: "m", author: ident, committer: ident, parent: c1.commit, expectedOld: null }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});
