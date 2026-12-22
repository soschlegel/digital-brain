/**
 * Push-Spiegel ohne Datenbank: Adressen, Links, ls-remote, Fehlertexte,
 * Anmeldung, Rechte-Regeln, Pull-Request-Text.
 */
import { describe, expect, it } from "vitest";

import { canConfigurePushTarget, canPullFromPushTarget, canRunPushTarget, type Actor, type ProjectAccessContext } from "@/lib/access";
import { parseMirrorUrl, redactSecrets } from "@/lib/git/mirror-url";
import {
  describePushFailure,
  githubRepoOfUrl,
  mergeProposalUrl,
  parseLsRemote,
  pullBranchName,
  pushAuthHeader,
  pushMirrorDelayMs,
  sideBranchName,
  targetWebUrl,
} from "@/lib/git/push-mirror";
import { ensurePullRequest, pullRequestText } from "@/lib/git/push-mirror-github";

const A = "a".repeat(40);
const B = "b".repeat(40);

describe("Adressen und Links", () => {
  it("github.com erkannt, sonst nicht", () => {
    expect(githubRepoOfUrl(new URL("https://github.com/eigner/ziel.git"))).toEqual({ owner: "eigner", name: "ziel" });
    expect(githubRepoOfUrl(new URL("https://github.com/eigner/ziel"))).toEqual({ owner: "eigner", name: "ziel" });
    expect(githubRepoOfUrl(new URL("https://GitHub.com/eigner/ziel/"))).toEqual({ owner: "eigner", name: "ziel" });
    expect(githubRepoOfUrl(new URL("https://github.com/eigner/ziel/tree/main"))).toBeNull();
    expect(githubRepoOfUrl(new URL("https://github.com:8443/eigner/ziel"))).toBeNull();
    expect(githubRepoOfUrl(new URL("https://gitlab.com/eigner/ziel.git"))).toBeNull();
    expect(githubRepoOfUrl(new URL("https://github.com.example.org/eigner/ziel.git"))).toBeNull();
  });

  it("Link zum Zusammenführen: GitHub-Vergleich, GitLab-Merge-Request, sonst Repo-Adresse", () => {
    expect(mergeProposalUrl(new URL("https://github.com/eigner/ziel.git"), "main", "brain/main")).toBe("https://github.com/eigner/ziel/compare/main...brain/main?expand=1");
    const gl = mergeProposalUrl(new URL("https://gitlab.com/gruppe/unter/ziel.git"), "main", "brain/main");
    expect(gl).toBe("https://gitlab.com/gruppe/unter/ziel/-/merge_requests/new?merge_request%5Bsource_branch%5D=brain%2Fmain&merge_request%5Btarget_branch%5D=main");
    expect(mergeProposalUrl(new URL("https://gitlab.example.org/a/b.git"), "dev", "brain/dev")).toContain("/-/merge_requests/new?");
    expect(mergeProposalUrl(new URL("https://codeberg.org/eigner/ziel.git"), "main", "brain/main")).toBe("https://codeberg.org/eigner/ziel");
    expect(mergeProposalUrl(new URL("file:///tmp/ziel.git"), "main", "brain/main")).toBeNull();
    expect(targetWebUrl(new URL("https://git.example.org/a/b.git/"))).toBe("https://git.example.org/a/b");
  });

  it("Branch-Namen", () => {
    expect(sideBranchName("main")).toBe("brain/main");
    expect(pullBranchName("release/1")).toBe("ziel/release/1");
  });

  it("Ziel-Adressen: nur https, keine Zugangsdaten, keine internen Adressen (Meldungen nennen das Ziel)", () => {
    expect(() => parseMirrorUrl("http://example.com/a.git", { role: "target" })).toThrow(/Nur https:\/\/-Adressen sind als Ziel erlaubt/);
    expect(() => parseMirrorUrl("https://nutzer:pw@example.com/a.git", { role: "target" })).toThrow(/Zugangsdaten/);
    expect(() => parseMirrorUrl("https://192.168.1.2/a.git", { role: "target" })).toThrow(/Interne Adressen sind als Ziel/);
    expect(() => parseMirrorUrl("https://intern.local/a.git", { role: "target" })).toThrow(/Interne Adressen/);
    expect(() => parseMirrorUrl("", { role: "target" })).toThrow(/Ziel-URL/);
    expect(parseMirrorUrl("https://github.com/eigner/ziel.git", { role: "target" }).toString()).toBe("https://github.com/eigner/ziel.git");
    // Spiegel bleiben bei „Quelle“
    expect(() => parseMirrorUrl("http://example.com/a.git")).toThrow(/als Quelle/);
  });

  it("Ruhezeit aus der Umgebung (leer/Unsinn = 20 s)", () => {
    expect(pushMirrorDelayMs({})).toBe(20_000);
    expect(pushMirrorDelayMs({ GIT_PUSH_MIRROR_DELAY_SECONDS: "" })).toBe(20_000);
    expect(pushMirrorDelayMs({ GIT_PUSH_MIRROR_DELAY_SECONDS: "5" })).toBe(5_000);
  });
});

describe("git-Ausgaben", () => {
  it("ls-remote: nur vollständige Zeilen", () => {
    const m = parseLsRemote(`${A}\trefs/heads/main\n${B}\trefs/heads/brain/main\nquatsch\n`);
    expect([...m]).toEqual([
      ["refs/heads/main", A],
      ["refs/heads/brain/main", B],
    ]);
  });

  it("Fehler der Gegenseite → verständlicher Text, Wiederholung nur bei Netzfehlern", () => {
    const big = describePushFailure("remote: error: GH001: Large files detected.\nremote: error: File x.bin is 120.00 MB; this exceeds GitHub's file size limit of 100.00 MB");
    expect(big).toMatchObject({ kind: "size", retry: false });
    expect(big.message).toMatch(/100 MB/);
    expect(describePushFailure("error: RPC failed; HTTP 413 curl 22 The requested URL returned error: 413")).toMatchObject({ kind: "size" });
    expect(describePushFailure("remote: error: GH006: Protected branch update failed for refs/heads/main.")).toMatchObject({ kind: "protected", retry: false });
    expect(describePushFailure("fatal: unable to access 'https://x/': The requested URL returned error: 403")).toMatchObject({ kind: "permission", retry: false });
    expect(describePushFailure("remote: Permission to eigner/ziel.git denied to someone.")).toMatchObject({ kind: "permission" });
    expect(describePushFailure("fatal: Authentication failed for 'https://x/'")).toMatchObject({ kind: "auth", retry: false });
    expect(describePushFailure("remote: Repository not found.\nfatal: repository 'https://x/' not found")).toMatchObject({ kind: "notfound" });
    expect(describePushFailure("!\trefs/heads/main:refs/heads/main\t[rejected] (stale info)")).toMatchObject({ kind: "stale" });
    expect(describePushFailure("! [rejected]        main -> main (fetch first)")).toMatchObject({ kind: "stale" });
    expect(describePushFailure("fatal: unable to access 'https://x/': Could not resolve host: x")).toMatchObject({ kind: "network", retry: true });
    expect(describePushFailure("fatal: unable to access 'https://x/': Failed to connect to x port 443")).toMatchObject({ kind: "network", retry: true });
    expect(describePushFailure("git push: Zeitlimit überschritten.")).toMatchObject({ kind: "network", retry: true });
    expect(describePushFailure("irgendwas")).toMatchObject({ kind: "other", retry: false });
  });

  it("Anmeldung: Basic mit x-access-token bzw. Benutzername; Schwärzen entfernt alle Formen", () => {
    const h = pushAuthHeader("geheim-1234", null);
    expect(Buffer.from(h.replace(/^Basic /, ""), "base64").toString()).toBe("x-access-token:geheim-1234");
    expect(Buffer.from(pushAuthHeader("geheim-1234", "oauth2").replace(/^Basic /, ""), "base64").toString()).toBe("oauth2:geheim-1234");
    const text = `fehler geheim-1234 Authorization: ${h} ${h.replace(/^Basic /, "")} https://u:geheim-1234@host/x`;
    const out = redactSecrets(text, ["geheim-1234", h, h.replace(/^Basic /, "")]);
    expect(out).not.toContain("geheim-1234");
    expect(out).not.toContain(h.replace(/^Basic /, ""));
  });
});

describe("Pull Request (ohne Netz)", () => {
  it("Text nennt nur Repo-Name und Commit-Kürzel", () => {
    const t = pullRequestText("Mein Repo", A, "brain/main", "main");
    expect(t.title).toBe(`Stand aus dem Digital Brain übernehmen (Mein Repo, ${A.slice(0, 7)})`);
    expect(t.body).toContain("brain/main");
    expect(t.body).not.toContain(A);
  });

  it("nicht erreichbar → denied ohne Token", async () => {
    const r = await ensurePullRequest(
      { owner: "o", name: "n" },
      "token-xyz-123",
      { head: "brain/main", base: "main", title: "t", body: "b" },
      {
        fetchFn: async () => {
          throw new Error("connect ECONNREFUSED token-xyz-123");
        },
      },
    );
    expect(r.kind).toBe("denied");
    expect(JSON.stringify(r)).not.toContain("token-xyz-123");
  });
});

describe("Rechte-Regeln", () => {
  const ctx = (over: Partial<ProjectAccessContext> = {}): ProjectAccessContext => ({
    projectId: "p",
    ownerId: "owner",
    isPrivate: false,
    archived: false,
    archivedTopicIds: [],
    projectRole: null,
    topicRoles: new Map(),
    topicIds: ["t"],
    ...over,
  });
  const session = (userId: string, userRole: "USER" | "ADMIN" = "USER"): Actor => ({ kind: "session", userId, userRole });
  const hosted = { kind: "HOSTED" as const, topicId: null };

  it("einrichten: Verwalter über Web; privat nur Eigentümer; nie Spiegel, Archiv oder Key", () => {
    expect(canConfigurePushTarget(session("owner"), ctx(), hosted)).toBe(true);
    expect(canConfigurePushTarget(session("m"), ctx({ projectRole: "MANAGER" }), hosted)).toBe(true);
    expect(canConfigurePushTarget(session("e"), ctx({ projectRole: "EDITOR" }), hosted)).toBe(false);
    expect(canConfigurePushTarget(session("m"), ctx({ projectRole: "MANAGER", isPrivate: true }), hosted)).toBe(false);
    expect(canConfigurePushTarget(session("owner"), ctx({ isPrivate: true }), hosted)).toBe(true);
    expect(canConfigurePushTarget(session("owner"), ctx({ archived: true }), hosted)).toBe(false);
    expect(canConfigurePushTarget(session("owner"), ctx(), { kind: "MIRROR", topicId: null })).toBe(false);
    expect(canConfigurePushTarget(session("admin", "ADMIN"), ctx(), hosted)).toBe(true);
    const key: Actor = { kind: "apiKey", userId: "owner", userRole: "USER", apiKeyId: "k", scopes: [{ projectId: "p", access: "WRITE" }] };
    expect(canConfigurePushTarget(key, ctx(), hosted)).toBe(false);
    expect(canRunPushTarget(key, ctx(), hosted)).toBe(true);
    expect(canPullFromPushTarget(key, ctx(), hosted)).toBe(false);
  });

  it("übertragen/holen: ab EDITOR, Topic-Rolle zählt", () => {
    expect(canRunPushTarget(session("v"), ctx({ projectRole: "VIEWER" }), hosted)).toBe(false);
    expect(canRunPushTarget(session("e"), ctx({ projectRole: "EDITOR" }), hosted)).toBe(true);
    expect(canPullFromPushTarget(session("e"), ctx({ projectRole: "EDITOR" }), hosted)).toBe(true);
    expect(canPullFromPushTarget(session("e"), ctx({ projectRole: "EDITOR", archived: true }), hosted)).toBe(false);
    const inTopic = { kind: "HOSTED" as const, topicId: "t" };
    expect(canRunPushTarget(session("e"), ctx({ projectRole: "EDITOR", topicRoles: new Map([["t", "VIEWER"]]) }), inTopic)).toBe(false);
    expect(canConfigurePushTarget(session("m"), ctx({ topicRoles: new Map([["t", "MANAGER"]]) }), inTopic)).toBe(true);
  });
});
