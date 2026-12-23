/**
 * Repo-Zugriffstokens — rein: Format (lib/auth/repo-token-format.ts) und
 * Regel 9 in lib/access/rules.ts, dazu die Standard-Ablehnung des neuen
 * Akteurs in allen übrigen Regeln.
 */
import { describe, expect, it } from "vitest";

import {
  canArchiveProject,
  canCommitToRepo,
  canConfigureGithubBackup,
  canConfigurePushTarget,
  canCreateProject,
  canCreateRepoToken,
  canCreateTopic,
  canExportContent,
  canLoadFileFromUrl,
  canManageAllRepoTokens,
  canManageProject,
  canManagePublicShare,
  canManageRepoToken,
  canManageTopic,
  canPullFromPushTarget,
  canRunGithubBackup,
  canRunPushTarget,
  canSeeProject,
  canSetProjectPrivacy,
  canSharePublicly,
  canUseMailInbox,
  canUseTransfer,
  effectiveContentRole,
  gitRepoRole,
  keyMayCommitToRepos,
  keyMayCreateTopics,
  repoTokenRole,
  transferAccessOf,
  visibleTopicIds,
  canAdministrate,
} from "@/lib/access/rules";
import type { Actor, MemberRole, ProjectAccessContext, ScopeAccess } from "@/lib/access/types";
import {
  generateRepoToken,
  hashRepoToken,
  isRepoTokenFormat,
  looksLikeRepoToken,
  REPO_TOKEN_DAYS,
  repoTokenState,
} from "@/lib/auth/repo-token-format";
import { keyPrefixOf } from "@/lib/auth/api-key-format";
import { isUploadToken } from "@/lib/content/upload-tickets";

const P = "p1";
const T1 = "t1";
const OWNER = "owner";
const REPO = { id: "r1", kind: "HOSTED" as const, topicId: null };
const TOPIC_REPO = { id: "r2", kind: "HOSTED" as const, topicId: T1 };
const MIRROR = { id: "r3", kind: "MIRROR" as const, topicId: null };

function ctx(opts: { projectRole?: MemberRole | null; topics?: Record<string, MemberRole>; isPrivate?: boolean; archived?: boolean; archivedTopics?: string[] } = {}): ProjectAccessContext {
  return {
    projectId: P,
    ownerId: OWNER,
    isPrivate: opts.isPrivate ?? false,
    archived: opts.archived ?? false,
    archivedTopicIds: opts.archivedTopics ?? [],
    projectRole: opts.projectRole ?? null,
    topicRoles: new Map(Object.entries(opts.topics ?? {})),
    topicIds: [T1, "t2"],
  };
}

const session = (id = "u", role: "USER" | "ADMIN" = "USER"): Actor => ({ kind: "session", userId: id, userRole: role });
const token = (access: ScopeAccess, repoId = REPO.id, id = "u", role: "USER" | "ADMIN" = "USER"): Actor => ({
  kind: "repoToken",
  userId: id,
  userRole: role,
  repoTokenId: "tok",
  repoId,
  access,
  tokenName: "Cloud",
  tokenPrefix: "dbr_abcdefgh",
});

describe("Format", () => {
  it("dbr_ + 48 Zeichen base64url, Präfix zur Anzeige, Hash", () => {
    const t = generateRepoToken();
    expect(t.secret).toMatch(/^dbr_[A-Za-z0-9_-]{48}$/);
    expect(isRepoTokenFormat(t.secret)).toBe(true);
    expect(looksLikeRepoToken(t.secret)).toBe(true);
    expect(t.prefix).toBe(t.secret.slice(0, 12));
    expect(t.hash).toBe(hashRepoToken(t.secret));
    expect(t.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(generateRepoToken().secret).not.toBe(t.secret);
  });

  it("verwechselt sich weder mit API-Keys noch mit Upload-Tickets", () => {
    const t = generateRepoToken().secret;
    expect(keyPrefixOf(t)).toBeNull();
    expect(isUploadToken(t)).toBe(false);
    expect(looksLikeRepoToken("dbk_000000000000_x")).toBe(false);
    expect(isRepoTokenFormat("dbr_kurz")).toBe(false);
    expect(isRepoTokenFormat(`${t} `)).toBe(false);
  });

  it("Zustand: aktiv, abgelaufen, widerrufen; Laufzeiten", () => {
    const now = new Date("2026-12-13T12:00:00Z");
    expect(repoTokenState({ revokedAt: null, expiresAt: new Date("2026-12-14T00:00:00Z") }, now)).toBe("active");
    expect(repoTokenState({ revokedAt: null, expiresAt: now }, now)).toBe("expired");
    expect(repoTokenState({ revokedAt: now, expiresAt: new Date("2027-01-01T00:00:00Z") }, now)).toBe("revoked");
    expect([...REPO_TOKEN_DAYS]).toEqual([1, 7, 30, 90, 365]);
  });
});

describe("Regel 9: wirksame Rolle am eigenen Repo", () => {
  it("Minimum aus Token-Recht und Rolle der Person", () => {
    expect(repoTokenRole(token("WRITE"), ctx({ projectRole: "EDITOR" }), REPO)).toBe("EDITOR");
    expect(repoTokenRole(token("READ"), ctx({ projectRole: "EDITOR" }), REPO)).toBe("VIEWER");
    expect(repoTokenRole(token("WRITE"), ctx({ projectRole: "VIEWER" }), REPO)).toBe("VIEWER");
    expect(repoTokenRole(token("WRITE"), ctx({ projectRole: "MANAGER" }), REPO)).toBe("EDITOR");
    // Rolle entzogen → nichts
    expect(repoTokenRole(token("WRITE"), ctx({ projectRole: null }), REPO)).toBe("NONE");
    // Eigentümer
    expect(repoTokenRole(token("WRITE", REPO.id, OWNER), ctx(), REPO)).toBe("EDITOR");
  });

  it("nur das eigene Repo; jedes andere NONE", () => {
    expect(repoTokenRole(token("WRITE", "anderes"), ctx({ projectRole: "MANAGER" }), REPO)).toBe("NONE");
    expect(gitRepoRole(token("WRITE", "anderes"), ctx({ projectRole: "MANAGER" }), REPO)).toBe("NONE");
    expect(repoTokenRole(session(), ctx({ projectRole: "MANAGER" }), REPO)).toBe("NONE");
  });

  it("Topic-Rolle zählt (auch niedriger), Topic fremd → NONE", () => {
    expect(repoTokenRole(token("WRITE", TOPIC_REPO.id), ctx({ projectRole: "EDITOR", topics: { [T1]: "VIEWER" } }), TOPIC_REPO)).toBe("VIEWER");
    expect(repoTokenRole(token("WRITE", TOPIC_REPO.id), ctx({ topics: { [T1]: "EDITOR" } }), TOPIC_REPO)).toBe("EDITOR");
    expect(repoTokenRole(token("WRITE", TOPIC_REPO.id), ctx({ projectRole: "EDITOR", topics: { [T1]: "NONE" } }), TOPIC_REPO)).toBe("NONE");
    expect(repoTokenRole(token("WRITE", "rx"), ctx({ projectRole: "EDITOR" }), { id: "rx", kind: "HOSTED", topicId: "fremd" })).toBe("NONE");
  });

  it("Spiegel: höchstens lesen; Archiv: höchstens lesen", () => {
    expect(repoTokenRole(token("WRITE", MIRROR.id), ctx({ projectRole: "MANAGER" }), MIRROR)).toBe("VIEWER");
    expect(repoTokenRole(token("WRITE"), ctx({ projectRole: "EDITOR", archived: true }), REPO)).toBe("VIEWER");
  });

  it("Admin: nicht privat wie Admin, privat ohne Sonderrecht", () => {
    expect(repoTokenRole(token("WRITE", REPO.id, "a", "ADMIN"), ctx(), REPO)).toBe("EDITOR");
    expect(repoTokenRole(token("WRITE", REPO.id, "a", "ADMIN"), ctx({ isPrivate: true }), REPO)).toBe("NONE");
    expect(repoTokenRole(token("READ", REPO.id, "a", "ADMIN"), ctx({ isPrivate: true, projectRole: "VIEWER" }), REPO)).toBe("VIEWER");
  });

  it("gitRepoRole: Sitzung und API-Key unverändert wie am Ort", () => {
    const c = ctx({ projectRole: "EDITOR" });
    expect(gitRepoRole(session(), c, REPO)).toBe(effectiveContentRole(session(), c, null));
    const key: Actor = { kind: "apiKey", userId: "u", userRole: "USER", apiKeyId: "k", scopes: [{ projectId: P, access: "READ" }] };
    expect(gitRepoRole(key, c, REPO)).toBe("VIEWER");
  });
});

describe("Regel 9: überall sonst Ablehnung", () => {
  const c = ctx({ projectRole: "MANAGER" });
  const t = token("WRITE");
  const tOwner = token("WRITE", REPO.id, OWNER);

  it("keine wirksame Rolle an Orten, kein Projekt sichtbar", () => {
    expect(effectiveContentRole(t, c, null)).toBe("NONE");
    expect(effectiveContentRole(t, c, T1)).toBe("NONE");
    expect(effectiveContentRole(tOwner, ctx(), null)).toBe("NONE");
    expect(canSeeProject(t, c)).toBe(false);
    expect(visibleTopicIds(t, c)).toEqual([]);
  });

  it("keine Verwaltung, kein Export, kein Transfer, keine Ausnahmen 5a–5c", () => {
    expect(canManageProject(tOwner, ctx())).toBe(false);
    expect(canManageTopic(tOwner, ctx(), T1)).toBe(false);
    expect(canArchiveProject(tOwner, ctx())).toBe(false);
    expect(canSetProjectPrivacy(tOwner, ctx())).toBe(false);
    expect(canCreateProject(t)).toBe(false);
    expect(canCreateTopic(tOwner, ctx())).toBe(false);
    expect(keyMayCreateTopics(t)).toBe(false);
    expect(canCommitToRepo(tOwner, ctx(), REPO)).toBe(false);
    expect(keyMayCommitToRepos(t)).toBe(false);
    expect(canLoadFileFromUrl(t, { pageFetchEnabled: true })).toBe(false);
    expect(canExportContent(t)).toBe(false);
    expect(transferAccessOf(t)).toBe("NONE");
    expect(canUseTransfer(t, "send")).toBe(false);
    expect(canUseTransfer(t, "read")).toBe(false);
    expect(canUseMailInbox(t)).toBe(false);
    expect(canAdministrate(token("WRITE", REPO.id, "a", "ADMIN"))).toBe(false);
  });

  it("keine Sicherung, kein Push-Ziel, keine Teilen-Links", () => {
    expect(canConfigureGithubBackup(tOwner, ctx(), null)).toBe(false);
    expect(canRunGithubBackup(tOwner, ctx(), null)).toBe(false);
    expect(canConfigurePushTarget(tOwner, ctx(), REPO)).toBe(false);
    expect(canRunPushTarget(tOwner, ctx(), REPO)).toBe(false);
    expect(canPullFromPushTarget(tOwner, ctx(), REPO)).toBe(false);
    expect(canSharePublicly(tOwner, ctx(), null, { enabled: true })).toBe(false);
    expect(canManagePublicShare(tOwner, ctx(), { createdById: OWNER, topicId: null })).toBe(false);
  });

  it("keine Tokens anlegen oder verwalten mit einem Token", () => {
    expect(canCreateRepoToken(tOwner, ctx(), REPO, "READ")).toBe(false);
    expect(canManageAllRepoTokens(tOwner, ctx(), REPO)).toBe(false);
    expect(canManageRepoToken(tOwner, ctx(), REPO, { userId: OWNER })).toBe(false);
  });
});

describe("Regel 9: Tokens anlegen und verwalten (Web-Sitzung)", () => {
  it("Lese-Token ab VIEWER, Schreib-Token ab EDITOR", () => {
    expect(canCreateRepoToken(session(), ctx({ projectRole: "VIEWER" }), REPO, "READ")).toBe(true);
    expect(canCreateRepoToken(session(), ctx({ projectRole: "VIEWER" }), REPO, "WRITE")).toBe(false);
    expect(canCreateRepoToken(session(), ctx({ projectRole: "EDITOR" }), REPO, "WRITE")).toBe(true);
    expect(canCreateRepoToken(session(), ctx(), REPO, "READ")).toBe(false);
  });

  it("Spiegel nur lesen, Archiv nur lesen, API-Key nie", () => {
    expect(canCreateRepoToken(session(), ctx({ projectRole: "MANAGER" }), MIRROR, "WRITE")).toBe(false);
    expect(canCreateRepoToken(session(), ctx({ projectRole: "MANAGER" }), MIRROR, "READ")).toBe(true);
    expect(canCreateRepoToken(session(), ctx({ projectRole: "EDITOR", archived: true }), REPO, "WRITE")).toBe(false);
    expect(canCreateRepoToken(session(), ctx({ projectRole: "EDITOR", archived: true }), REPO, "READ")).toBe(true);
    const key: Actor = { kind: "apiKey", userId: "u", userRole: "USER", apiKeyId: "k", scopes: [{ projectId: P, access: "WRITE" }] };
    expect(canCreateRepoToken(key, ctx({ projectRole: "MANAGER" }), REPO, "READ")).toBe(false);
  });

  it("privat: Admin ohne Mitgliedschaft legt nichts an", () => {
    expect(canCreateRepoToken(session("a", "ADMIN"), ctx({ isPrivate: true }), REPO, "READ")).toBe(false);
    expect(canCreateRepoToken(session("a", "ADMIN"), ctx(), REPO, "WRITE")).toBe(true);
  });

  it("eigene immer (solange lesbar), alle nur als Verwalter des Orts", () => {
    const own = { userId: "u" };
    const foreign = { userId: "x" };
    expect(canManageRepoToken(session(), ctx({ projectRole: "VIEWER" }), REPO, own)).toBe(true);
    expect(canManageRepoToken(session(), ctx({ projectRole: "EDITOR" }), REPO, foreign)).toBe(false);
    expect(canManageRepoToken(session(), ctx({ projectRole: "MANAGER" }), REPO, foreign)).toBe(true);
    expect(canManageRepoToken(session(), ctx(), REPO, own)).toBe(false);
    expect(canManageAllRepoTokens(session(), ctx({ projectRole: "EDITOR" }), REPO)).toBe(false);
    expect(canManageAllRepoTokens(session("a", "ADMIN"), ctx(), REPO)).toBe(true);
    expect(canManageAllRepoTokens(session("a", "ADMIN"), ctx({ isPrivate: true }), REPO)).toBe(false);
    // Topic: Topic-Verwalter
    expect(canManageAllRepoTokens(session(), ctx({ projectRole: "EDITOR", topics: { [T1]: "MANAGER" } }), TOPIC_REPO)).toBe(true);
    // Archiv: Widerrufen bleibt
    expect(canManageRepoToken(session(), ctx({ projectRole: "VIEWER", archived: true }), REPO, own)).toBe(true);
  });
});
