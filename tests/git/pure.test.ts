import { describe, expect, it } from "vitest";

import { FailureLimiter } from "@/lib/git/auth-limit";
import { parseCgiHead, pktLine } from "@/lib/git/cgi";
import { basicPassword, parseGitRoute } from "@/lib/git/http";
import { looksMinified, selectIndexableFiles } from "@/lib/git/index-source";
import { repoFileHref, repoFileHrefFrom, repoTreeHref } from "@/lib/git/links";
import { basicAuthHeader } from "@/lib/git/mirror";
import { curlResolveEntry, isPublicAddress, mirrorAllowsLocal, parseMirrorUrl, redactSecrets, resolvePublicAddresses } from "@/lib/git/mirror-url";
import { splitPatch, type TreeEntry } from "@/lib/git/repo-git";
import {
  isValidRefName,
  isValidRepoSlug,
  isValidRevision,
  normalizeRepoPath,
  repoSlugFrom,
  safeRepoPath,
} from "@/lib/git/validate";

describe("Refs und Revisionen", () => {
  it("erlaubt übliche Branch- und Tag-Namen", () => {
    for (const ok of ["main", "master", "feature/x", "release-1.2", "v1.0.0", "user/name/topic", "a_b", "ä-umlaut"]) {
      expect(isValidRefName(ok), ok).toBe(true);
    }
  });

  it("lehnt gefährliche oder ungültige Namen ab", () => {
    for (const bad of [
      "",
      "-x",
      "--upload-pack=evil",
      "a..b",
      "a b",
      "a~1",
      "a^",
      "a:b",
      "a?",
      "a*",
      "a[",
      "a\\b",
      "/a",
      "a/",
      "a//b",
      "a.",
      ".a",
      "a/.b",
      "a.lock",
      "a/b.lock",
      "@",
      "a@{1}",
      "HEAD",
      "refs/heads/main",
      "a\u0000b",
      "a\nb",
      "x".repeat(201),
    ]) {
      expect(isValidRefName(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it("Revision: Commit-Id oder Ref-Name, keine Ausdrücke", () => {
    expect(isValidRevision("abc1234")).toBe(true);
    expect(isValidRevision("0123456789abcdef0123456789abcdef01234567")).toBe(true);
    expect(isValidRevision("main")).toBe(true);
    expect(isValidRevision("main~2")).toBe(false);
    expect(isValidRevision("HEAD^")).toBe(false);
    expect(isValidRevision("a..b")).toBe(false);
    expect(isValidRevision("-n")).toBe(false);
  });
});

describe("Pfade im Repo", () => {
  it("normalisiert", () => {
    expect(normalizeRepoPath("")).toBe("");
    expect(normalizeRepoPath("/")).toBe("");
    expect(normalizeRepoPath("src//lib/")).toBe("src/lib");
    expect(normalizeRepoPath("/a/b.ts")).toBe("a/b.ts");
    expect(normalizeRepoPath("-rf")).toBe("-rf"); // nur hinter `--` bzw. als <commit>:<pfad> verwendet
  });

  it("lehnt Ausbrüche und Steuerzeichen ab", () => {
    for (const bad of ["..", "../x", "a/../../b", "a/./b", "a\\b", "a\u0000b", "a\nb", ":(glob)*", "x".repeat(5000)]) {
      expect(safeRepoPath(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe("Repo-Kurznamen", () => {
  it("prüft und schlägt vor", () => {
    expect(isValidRepoSlug("mein-repo")).toBe(true);
    expect(isValidRepoSlug("a.b_c")).toBe(true);
    expect(isValidRepoSlug("x.git")).toBe(false);
    expect(isValidRepoSlug("-x")).toBe(false);
    expect(isValidRepoSlug("a..b")).toBe(false);
    expect(isValidRepoSlug("Gross")).toBe(false);
    expect(repoSlugFrom("Mein Großes Repo!")).toBe("mein-grosses-repo");
    expect(repoSlugFrom("tool.git")).toBe("tool");
    expect(repoSlugFrom("…")).toBe("repo");
    expect(isValidRepoSlug(repoSlugFrom("  --Über..Allem--  "))).toBe(true);
  });
});

describe("Spiegel-URLs und SSRF-Schutz", () => {
  it("nur https ohne Zugangsdaten", () => {
    expect(parseMirrorUrl("https://github.com/a/b.git").hostname).toBe("github.com");
    expect(() => parseMirrorUrl("http://github.com/a/b.git")).toThrow(/https/);
    expect(() => parseMirrorUrl("git://github.com/a/b.git")).toThrow(/https/);
    expect(() => parseMirrorUrl("ssh://git@github.com/a/b.git")).toThrow(/https/);
    expect(() => parseMirrorUrl("file:///etc")).toThrow(/https/);
    expect(() => parseMirrorUrl("ext::sh -c touch% /tmp/pwned")).toThrow();
    expect(() => parseMirrorUrl("https://user:pw@github.com/a/b.git")).toThrow(/Zugangsdaten/);
    expect(() => parseMirrorUrl("https://localhost/a.git")).toThrow(/Interne/);
    expect(() => parseMirrorUrl("https://127.0.0.1/a.git")).toThrow(/Interne/);
    expect(() => parseMirrorUrl("https://2130706433/a.git")).toThrow(/Interne/); // 127.0.0.1 als Zahl
    expect(() => parseMirrorUrl("https://[::1]/a.git")).toThrow(/Interne/);
    expect(() => parseMirrorUrl("https://169.254.169.254/latest")).toThrow(/Interne/);
    expect(() => parseMirrorUrl("https://nas.local/a.git")).toThrow(/Interne/);
    // file:// nur mit E2E-Freigabe
    expect(parseMirrorUrl("file:///tmp/x", { allowLocal: true }).protocol).toBe("file:");
  });

  it("erkennt interne Adressen", () => {
    for (const ip of [
      "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
      "224.0.0.1", "255.255.255.255", "198.18.0.1", "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1",
      "::ffff:7f00:1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2001:db8::1", "ff02::1", "2002:0a00:0001::1",
    ]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
    for (const ip of ["140.82.121.3", "8.8.8.8", "172.32.0.1", "2606:4700::1111", "::ffff:8.8.8.8", "2a00:1450:4001::1"]) {
      expect(isPublicAddress(ip), ip).toBe(true);
    }
    expect(isPublicAddress("kein-ip")).toBe(false);
  });

  it("prüft alle aufgelösten Adressen (DNS) und nagelt sie fest", async () => {
    const fake = (addrs: string[]) => async () => addrs.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
    await expect(resolvePublicAddresses("example.org", fake(["93.184.216.34"]))).resolves.toEqual(["93.184.216.34"]);
    await expect(resolvePublicAddresses("evil.example", fake(["93.184.216.34", "10.0.0.5"]))).rejects.toThrow(/interne/);
    await expect(resolvePublicAddresses("evil.example", fake(["::1"]))).rejects.toThrow(/interne/);
    await expect(resolvePublicAddresses("none.example", fake([]))).rejects.toThrow(/auflösen/);
    expect(curlResolveEntry(new URL("https://example.org/x.git"), ["93.184.216.34", "2606:2800::1"])).toBe("example.org:443:93.184.216.34,[2606:2800::1]");
  });

  it("E2E-Freigabe nur mit Schalter UND Testdatenbank", () => {
    expect(mirrorAllowsLocal({ GIT_MIRROR_ALLOW_LOCAL: "e2e-only", DATABASE_URL: "postgresql://u:p@h/x_e2e" } as unknown as NodeJS.ProcessEnv)).toBe(true);
    expect(mirrorAllowsLocal({ GIT_MIRROR_ALLOW_LOCAL: "e2e-only", DATABASE_URL: "postgresql://u:p@h/digitalbrain" } as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(mirrorAllowsLocal({ GIT_MIRROR_ALLOW_LOCAL: "1", DATABASE_URL: "postgresql://u:p@h/x_e2e" } as unknown as NodeJS.ProcessEnv)).toBe(false);
  });

  it("entfernt Geheimnisse aus Meldungen", () => {
    const token = "ghp_secret123456";
    const header = basicAuthHeader(token);
    const msg = `fatal: Authorization: ${header} failed for https://x:${token}@github.com/a ${token}`;
    const red = redactSecrets(msg, [token, header, header.replace(/^Basic /, "")]);
    expect(red).not.toContain(token);
    expect(red).not.toContain(header.replace(/^Basic /, ""));
    expect(basicAuthHeader("user:pw")).toBe(`Basic ${Buffer.from("user:pw").toString("base64")}`);
  });
});

describe("CGI und Smart-HTTP", () => {
  it("liest Kopfzeilen und Status", () => {
    const buf = Buffer.from("Status: 404 Not Found\r\nContent-Type: text/plain\r\nExpires: Fri, 01 Jan 1980\r\n\r\nBODY");
    const head = parseCgiHead(buf)!;
    expect(head.status).toBe(404);
    expect(head.statusText).toBe("Not Found");
    expect(head.headers).toEqual([
      ["Content-Type", "text/plain"],
      ["Expires", "Fri, 01 Jan 1980"],
    ]);
    expect(buf.subarray(head.bodyOffset).toString()).toBe("BODY");
  });

  it("Standardstatus 200, LF-Zeilenenden, unvollständig, kaputt", () => {
    const buf = Buffer.from("Content-Type: application/x-git-upload-pack-advertisement\n\n001e# service");
    const head = parseCgiHead(buf)!;
    expect(head.status).toBe(200);
    expect(buf.subarray(head.bodyOffset).toString()).toBe("001e# service");
    expect(parseCgiHead(Buffer.from("Content-Type: x\r\n"))).toBeNull();
    expect(() => parseCgiHead(Buffer.from("kaputt\r\n\r\n"))).toThrow();
    expect(() => parseCgiHead(Buffer.from("Status: abc\r\n\r\n"))).toThrow();
    expect(() => parseCgiHead(Buffer.alloc(70 * 1024, 0x41))).toThrow(/zu groß/);
  });

  it("pkt-line", () => {
    expect(pktLine("# service=git-receive-pack\n").toString()).toBe("001f# service=git-receive-pack\n");
  });

  it("erlaubt nur Smart-HTTP-Aufrufe", () => {
    const q = (s: string) => new URLSearchParams(s);
    expect(parseGitRoute("/git/proj/repo.git/info/refs", q("service=git-upload-pack"), "GET")).toEqual({
      projectSlug: "proj",
      repoSlug: "repo",
      service: "upload-pack",
      phase: "advertise",
    });
    expect(parseGitRoute("/git/proj/Repo/git-receive-pack", q(""), "POST")?.service).toBe("receive-pack");
    expect(parseGitRoute("/git/proj/repo.git/info/refs", q(""), "GET")).toBeNull(); // dumb
    expect(parseGitRoute("/git/proj/repo.git/HEAD", q(""), "GET")).toBeNull();
    expect(parseGitRoute("/git/proj/repo.git/objects/info/packs", q(""), "GET")).toBeNull();
    expect(parseGitRoute("/git/proj/repo.git/git-upload-pack", q(""), "GET")).toBeNull();
    expect(parseGitRoute("/git/proj/repo.git/info/refs", q("service=git-upload-archive"), "GET")).toBeNull();
    expect(parseGitRoute("/git/%2e%2e/repo.git/info/refs", q("service=git-upload-pack"), "GET")).toBeNull();
    expect(parseGitRoute("/git/proj/..%2f..%2fx/info/refs", q("service=git-upload-pack"), "GET")).toBeNull();
  });

  it("Basic-Auth: Passwort = API-Key", () => {
    const h = (s: string) => `Basic ${Buffer.from(s).toString("base64")}`;
    expect(basicPassword(h("egal:dbk_abc_def"))).toBe("dbk_abc_def");
    expect(basicPassword(h(":dbk_x"))).toBe("dbk_x");
    expect(basicPassword(h("nur-name"))).toBeNull();
    expect(basicPassword(h("name:"))).toBeNull();
    expect(basicPassword("Bearer xyz")).toBeNull();
    expect(basicPassword(undefined)).toBeNull();
  });

  it("begrenzt Fehlversuche", () => {
    const l = new FailureLimiter({ maxFailures: 3, windowMs: 1000, blockMs: 5000, maxEntries: 100 });
    l.fail("a", 0);
    l.fail("a", 10);
    expect(l.blockedFor("a", 20)).toBe(0);
    l.fail("a", 20);
    expect(l.blockedFor("a", 30)).toBeGreaterThan(0);
    expect(l.blockedFor("b", 30)).toBe(0);
    expect(l.blockedFor("a", 6000)).toBe(0);
    // Fenster abgelaufen → neu zählen
    l.fail("c", 0);
    l.fail("c", 2000);
    l.fail("c", 2001);
    expect(l.blockedFor("c", 2002)).toBe(0);
  });
});

describe("Auswahl für den Index", () => {
  const e = (path: string, size = 100, mode = "100644", type: TreeEntry["type"] = "blob"): TreeEntry => ({
    name: path.split("/").pop()!,
    path,
    type,
    mode,
    oid: "a".repeat(40),
    size,
  });

  it("filtert Abhängigkeiten, Lockfiles, minifiziertes, Binäres und Großes", () => {
    const { files, skipped } = selectIndexableFiles([
      e("src/index.ts"),
      e("README.md"),
      e("node_modules/x/index.js"),
      e("web/dist/app.js"),
      e("package-lock.json"),
      e("Cargo.lock"),
      e("public/app.min.js"),
      e("public/app.js.map"),
      e("logo.png"),
      e("fonts/a.woff2"),
      e("big.txt", 600 * 1024),
      e("empty.txt", 0),
      e("link", 10, "120000"),
      e("sub", 0, "160000", "commit"),
      e("scripts/run.sh", 50, "100755"),
    ]);
    expect(files.map((f) => f.path)).toEqual(["README.md", "scripts/run.sh", "src/index.ts"]);
    expect(skipped.get("dir")).toBe(2);
    expect(skipped.get("lockfile")).toBe(2);
    expect(skipped.get("minified")).toBe(2);
    expect(skipped.get("binary")).toBe(2);
    expect(skipped.get("size")).toBe(2);
    expect(skipped.get("type")).toBe(2);
  });

  it("Obergrenzen für Anzahl und Gesamtgröße", () => {
    const many = Array.from({ length: 10 }, (_, i) => e(`f${i}.ts`, 100));
    expect(selectIndexableFiles(many, { maxFileBytes: 1000, maxFiles: 3, maxTotalBytes: 1e9 }).files).toHaveLength(3);
    expect(selectIndexableFiles(many, { maxFileBytes: 1000, maxFiles: 100, maxTotalBytes: 450 }).files).toHaveLength(4);
  });

  it("erkennt minifizierten Text", () => {
    expect(looksMinified("a".repeat(6000))).toBe(true);
    expect(looksMinified(Array.from({ length: 200 }, () => "const x = 1;").join("\n"))).toBe(false);
  });
});

describe("Diff und Links", () => {
  it("teilt einen Patch je Datei", () => {
    const patch = [
      "diff --git a/a.txt b/a.txt",
      "index 1..2 100644",
      "--- a/a.txt",
      "+++ b/a.txt",
      "@@ -1 +1 @@",
      "-alt",
      "+neu",
      "diff --git a/bild.png b/bild.png",
      "new file mode 100644",
      "Binary files /dev/null and b/bild.png differ",
      "diff --git a/x.ts b/y.ts",
      "similarity index 90%",
      "rename from x.ts",
      "rename to y.ts",
    ].join("\n");
    const files = splitPatch(patch);
    expect(files.map((f) => f.path)).toEqual(["a.txt", "bild.png", "y.ts"]);
    expect(files[1].binary).toBe(true);
    expect(files[2].oldPath).toBe("x.ts");
    expect(files[0].patch).toContain("+neu");
  });

  it("baut Adressen mit Ref und Zeilen", () => {
    const place = { projectSlug: "p", topicSlug: "t" };
    expect(repoTreeHref(place, "r", null, "")).toBe("/projekte/p/topics/t/repos/r");
    expect(repoTreeHref(place, "r", "feature/x", "src/a b")).toBe("/projekte/p/topics/t/repos/r/baum/src/a%20b?ref=feature%2Fx");
    expect(repoFileHref({ projectSlug: "p" }, "r", null, "src/x.ts", { start: 10, end: 42 })).toBe("/projekte/p/repos/r/datei/src/x.ts?zeilen=10-42#L10");
    expect(repoFileHrefFrom("/projekte/p/repos/r", "v1", "a.md")).toBe("/projekte/p/repos/r/datei/a.md?ref=v1");
  });
});
