/**
 * Sicherung nach GitHub — reine Teile: Repo-Angabe, Eingaben,
 * Token-Bereinigung, Privat-Prüfung mit ersetzter API (kein Netzverkehr),
 * Test-Ausnahmen nur mit Testdatenbank, Auslassen zu großer Dateien.
 */
import { describe, expect, it } from "vitest";

import { checkGithubRepo, GithubCheckError, type GithubFetch } from "@/lib/github-backup/api";
import { backupEndpoints, testApiBase, testGitRoot } from "@/lib/github-backup/config";
import {
  backupPlaceKey,
  commitMessage,
  gitAuthHeader,
  githubBackupInput,
  isBackupTargetId,
  parseGithubRepo,
  redactToken,
  repoGitUrl,
  repoWebUrl,
} from "@/lib/github-backup/repo";
import { omitLargeFiles } from "@/lib/github-backup/run";
import type { ExportPlan } from "@/lib/export/types";

const TOKEN = "github_pat_ABCDEFGHIJKLMNOPQRSTUVWX0123456789";

describe("Repo-Angabe", () => {
  it.each([
    ["besitzer/sicherung", "besitzer", "sicherung"],
    ["  besitzer/sicherung  ", "besitzer", "sicherung"],
    ["besitzer/sicherung.git", "besitzer", "sicherung"],
    ["besitzer/sicherung/", "besitzer", "sicherung"],
    ["https://github.com/besitzer/sicherung", "besitzer", "sicherung"],
    ["https://github.com/besitzer/sicherung.git", "besitzer", "sicherung"],
    ["https://github.com/Be-Sitzer/my.repo_1-x/", "Be-Sitzer", "my.repo_1-x"],
  ])("nimmt %s an", (raw, owner, name) => {
    expect(parseGithubRepo(raw)).toEqual({ owner, name });
  });

  it.each([
    "",
    "sicherung",
    "a/b/c",
    "http://github.com/besitzer/sicherung",
    "https://gitlab.com/besitzer/sicherung",
    "https://github.com.example.org/besitzer/sicherung",
    "https://evil@github.com/besitzer/sicherung",
    "https://x:y@github.com/besitzer/sicherung",
    "https://github.com:8443/besitzer/sicherung",
    "https://github.com/besitzer/sicherung?x=1",
    "https://github.com/besitzer/sicherung#readme",
    "https://github.com/besitzer/sicherung/tree/main",
    "git@github.com:besitzer/sicherung.git",
    "ssh://git@github.com/besitzer/sicherung",
    "file:///tmp/besitzer/sicherung",
    "-besitzer/sicherung",
    "besitzer-/sicherung",
    "be--sitzer/sicherung",
    "besitzer/..",
    "besitzer/.",
    "besitzer/a b",
    "besitzer/x.git.git",
    "../besitzer",
    "besitzer\\sicherung",
    `${"a".repeat(40)}/x`,
    `a/${"b".repeat(101)}`,
  ])("lehnt %s ab", (raw) => {
    expect(parseGithubRepo(raw)).toBeNull();
  });

  it("baut Adressen nur für github.com, ohne Zugangsdaten", () => {
    const ref = { owner: "besitzer", name: "sicherung" };
    expect(repoWebUrl(ref)).toBe("https://github.com/besitzer/sicherung");
    expect(repoGitUrl(ref)).toBe("https://github.com/besitzer/sicherung.git");
  });

  it("prüft Eingaben mit zod: Branch-Standard main, ungültiger Branch, Token ohne Leerraum", () => {
    expect(githubBackupInput.parse({ repo: "besitzer/sicherung", branch: "", token: TOKEN }).branch).toBe("main");
    expect(githubBackupInput.safeParse({ repo: "besitzer/sicherung", branch: "a..b", token: TOKEN }).success).toBe(false);
    expect(githubBackupInput.safeParse({ repo: "besitzer/sicherung", branch: "-x", token: TOKEN }).success).toBe(false);
    expect(githubBackupInput.safeParse({ repo: "besitzer/sicherung", branch: "main", token: "kurz" }).success).toBe(false);
    expect(githubBackupInput.safeParse({ repo: "besitzer/sicherung", branch: "main", token: `${TOKEN} x` }).success).toBe(false);
    expect(githubBackupInput.safeParse({ repo: "besitzer/sicherung", branch: "main", token: "" }).success).toBe(true);
    const bad = githubBackupInput.safeParse({ repo: "https://gitlab.com/a/b", branch: "main", token: TOKEN });
    expect(bad.success).toBe(false);
  });

  it("Ort-Schlüssel, Ziel-Id, Commit-Nachricht", () => {
    expect(backupPlaceKey({ projectId: "p" })).toBe("project:p");
    expect(backupPlaceKey({ projectId: "p", topicId: "t" })).toBe("topic:t");
    expect(isBackupTargetId("cmabcdefghijklmnopqrstuvw")).toBe(true);
    expect(isBackupTargetId("../etc")).toBe(false);
    expect(isBackupTargetId("c../../x")).toBe(false);
    expect(commitMessage(new Date("2026-12-02T10:00:00Z"))).toMatch(/^Sicherung aus Digital Brain, .*2026/);
  });
});

describe("Token-Bereinigung", () => {
  it("entfernt Token, Basic-Form und Kopfzeilen aus Fehlertexten", () => {
    const header = gitAuthHeader(TOKEN);
    const basic = header.replace("Authorization: Basic ", "");
    const text = `fatal: ${TOKEN} | ${header} | ${basic} | https://x-access-token:${TOKEN}@github.com/a/b.git | x-access-token:${TOKEN}`;
    const out = redactToken(text, TOKEN);
    expect(out).not.toContain(TOKEN);
    expect(out).not.toContain(basic);
    expect(out).toContain("***");
  });

  it("bereinigt Kopfzeilen und URL-Zugangsdaten auch ohne bekanntes Token", () => {
    const out = redactToken("Authorization: Bearer abcdefgh https://user:pw@github.com/x", null);
    expect(out).not.toContain("abcdefgh");
    expect(out).not.toContain("user:pw");
  });
});

function fakeFetch(status: number, body: unknown, seen: Array<{ url: string; init: RequestInit }> = []): GithubFetch {
  return async (url, init) => {
    seen.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
}

describe("Privat-Prüfung über die GitHub-API (ersetzt)", () => {
  const ref = { owner: "besitzer", name: "sicherung" };

  it("privat mit Schreibrecht: in Ordnung; fester Host, Token nur als Kopfzeile, keine Weiterleitung", async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const r = await checkGithubRepo(ref, TOKEN, { fetchFn: fakeFetch(200, { private: true, default_branch: "main", permissions: { push: true } }, seen) });
    expect(r.defaultBranch).toBe("main");
    expect(seen[0].url).toBe("https://api.github.com/repos/besitzer/sicherung");
    expect(seen[0].url).not.toContain(TOKEN);
    expect(seen[0].init.redirect).toBe("manual");
    expect((seen[0].init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("öffentlich: abgelehnt mit „Ziel ist öffentlich“", async () => {
    await expect(checkGithubRepo(ref, TOKEN, { fetchFn: fakeFetch(200, { private: false, permissions: { push: true } }) })).rejects.toThrow(/Ziel ist öffentlich/);
  });

  it("fehlendes Feld „private“ gilt nicht als privat", async () => {
    await expect(checkGithubRepo(ref, TOKEN, { fetchFn: fakeFetch(200, { permissions: { push: true } }) })).rejects.toThrow(GithubCheckError);
  });

  it("404: nicht gefunden oder kein Zugriff", async () => {
    await expect(checkGithubRepo(ref, TOKEN, { fetchFn: fakeFetch(404, { message: "Not Found" }) })).rejects.toThrow(/nicht gefunden/);
  });

  it("kein Schreibrecht: abgelehnt", async () => {
    await expect(checkGithubRepo(ref, TOKEN, { fetchFn: fakeFetch(200, { private: true, permissions: { push: false, pull: true } }) })).rejects.toThrow(
      /nicht schreiben/,
    );
  });

  it("401, Weiterleitung, archiviert, Anfragegrenze", async () => {
    await expect(checkGithubRepo(ref, TOKEN, { fetchFn: fakeFetch(401, {}) })).rejects.toThrow(/Token ab/);
    await expect(checkGithubRepo(ref, TOKEN, { fetchFn: fakeFetch(301, {}) })).rejects.toThrow(/umbenannt/);
    await expect(checkGithubRepo(ref, TOKEN, { fetchFn: fakeFetch(200, { private: true, archived: true, permissions: { push: true } }) })).rejects.toThrow(/archiviert/);
    await expect(checkGithubRepo(ref, TOKEN, { fetchFn: fakeFetch(403, {}) })).rejects.toThrow(/verweigert/);
  });

  it("Netzfehler: Meldung ohne Token", async () => {
    const failing: GithubFetch = async () => {
      throw new Error(`connect ECONNREFUSED (Authorization: Bearer ${TOKEN})`);
    };
    const err = await checkGithubRepo(ref, TOKEN, { fetchFn: failing }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(GithubCheckError);
    expect((err as Error).message).toMatch(/nicht erreichbar/);
    expect((err as Error).message).not.toContain(TOKEN);
  });
});

describe("Test-Ausnahmen nur mit Testdatenbank", () => {
  const prodDb = "postgresql://u:p@db:5432/digitalbrain";
  const testDb = "postgresql://u:p@localhost:5433/digitalbrain_x_e2e";
  // Next erweitert ProcessEnv um Pflichtfelder (NODE_ENV) — hier nur die geprüften Variablen.
  const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;

  it("Produktion: fester Host, https", () => {
    const e = backupEndpoints(env({ DATABASE_URL: prodDb, GITHUB_BACKUP_TEST_API_URL: "http://127.0.0.1:9999", GITHUB_BACKUP_TEST_GIT_ROOT: "/tmp/x" }));
    expect(e.apiBase).toBe("https://api.github.com");
    expect(e.remote({ owner: "a", name: "b" })).toEqual({ url: "https://github.com/a/b.git", protocol: "https" });
    expect(e.test).toBe(false);
  });

  it("Testdatenbank: nur 127.0.0.1 mit Port und absoluter Ordner", () => {
    expect(testApiBase(env({ DATABASE_URL: testDb, GITHUB_BACKUP_TEST_API_URL: "http://127.0.0.1:4000" }))).toBe("http://127.0.0.1:4000");
    expect(testApiBase(env({ DATABASE_URL: testDb, GITHUB_BACKUP_TEST_API_URL: "http://evil.example:4000" }))).toBeNull();
    expect(testApiBase(env({ DATABASE_URL: testDb, GITHUB_BACKUP_TEST_API_URL: "https://127.0.0.1:4000" }))).toBeNull();
    expect(testGitRoot(env({ DATABASE_URL: testDb, GITHUB_BACKUP_TEST_GIT_ROOT: "relativ/ordner" }))).toBeNull();
    const root = process.platform === "win32" ? "C:\\tmp\\remotes" : "/tmp/remotes";
    const e = backupEndpoints(env({ DATABASE_URL: testDb, GITHUB_BACKUP_TEST_GIT_ROOT: root }));
    expect(e.remote({ owner: "a", name: "b" }).protocol).toBe("file");
    expect(e.remote({ owner: "a", name: "b" }).url).toMatch(/^file:\/\/.*\/a\/b\.git$/);
  });
});

describe("Zu große Dateien", () => {
  it("nimmt sie aus dem Plan und zählt sie", () => {
    const file = (id: string, size: number) => ({ id, name: `${id}.bin`, folder: "", size, sha256: "0".repeat(64), updatedAt: new Date(), path: `dateien/${id}.bin` });
    const plan = {
      scope: "topic",
      places: [{ files: [file("klein", 10), file("gross", 500)] }],
      counts: { files: 2 },
      estimatedBytes: 510,
      entries: 5,
    } as unknown as ExportPlan;
    const r = omitLargeFiles(plan, 100);
    expect(r.omitted).toEqual([{ path: "dateien/gross.bin", size: 500 }]);
    expect(r.plan.places[0].files.map((f) => f.id)).toEqual(["klein"]);
    expect(r.plan.counts.files).toBe(1);
    expect(r.plan.estimatedBytes).toBe(10);
    // Statt der Datei steht die Liste der ausgelassenen im Repo.
    expect(r.plan.entries).toBe(5);
    expect(omitLargeFiles(plan, 1000).plan).toBe(plan);
  });

  it("dateien.json entfällt, wenn nur ausgelassene Dateien Stichworte hatten", () => {
    const file = (id: string, size: number, tags: string[]) => ({ id, name: id, folder: "", size, sha256: "", updatedAt: new Date(0), tags, path: `dateien/${id}` });
    const plan = (files: unknown[]) =>
      ({ places: [{ files, filesJson: "dateien.json" }], counts: { files: files.length }, estimatedBytes: 0, entries: 4 }) as unknown as ExportPlan;
    const gone = omitLargeFiles(plan([file("klein", 10, []), file("gross", 500, ["Haus"])]), 100).plan;
    expect(gone.places[0].filesJson).toBeNull();
    // Ohne die Datei und dateien.json, dafür mit der Liste der ausgelassenen.
    expect(gone.entries).toBe(3);
    const kept = omitLargeFiles(plan([file("klein", 10, ["Haus"]), file("gross", 500, [])]), 100).plan;
    expect(kept.places[0].filesJson).toBe("dateien.json");
    expect(kept.entries).toBe(4);
  });
});
