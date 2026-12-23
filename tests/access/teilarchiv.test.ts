/**
 * Regel 7a (archiviertes Topic) und 7b (einzeln archivierte Notiz/Link) als
 * reine Funktionen (lib/access/rules.ts). Die Wege über die Datenbank prüft
 * tests/db/teilarchiv.db.test.ts.
 */
import { describe, expect, it } from "vitest";

import {
  archiveAllows,
  archiveCap,
  canArchiveEntry,
  canArchiveProject,
  canArchiveTopic,
  canCommitToRepo,
  canConfigureGithubBackup,
  canConfigurePushTarget,
  canCreateRepoToken,
  canManagePublicShare,
  canManageTopic,
  canRunGithubBackup,
  canRunPushTarget,
  canSharePublicly,
  effectiveContentRole,
  effectiveProjectRole,
  effectiveTopicRole,
  entryArchiveBlocks,
  gitRepoRole,
  placeArchived,
  publicShareCreatorEntitled,
  repoTokenRole,
  visibleTopicIds,
} from "@/lib/access/rules";
import type { Actor, KeyScope, MemberRole, ProjectAccessContext } from "@/lib/access/types";

const P = "p1";
const T1 = "t1"; // archiviert
const T2 = "t2"; // aktiv
const OWNER = "owner";

function ctx(opts: { projectRole?: MemberRole | null; topics?: Record<string, MemberRole>; isPrivate?: boolean; archived?: boolean; archivedTopics?: string[] } = {}): ProjectAccessContext {
  return {
    projectId: P,
    ownerId: OWNER,
    isPrivate: opts.isPrivate ?? false,
    archived: opts.archived ?? false,
    archivedTopicIds: opts.archivedTopics ?? [T1],
    projectRole: opts.projectRole ?? null,
    topicRoles: new Map(Object.entries(opts.topics ?? {})),
    topicIds: [T1, T2],
  };
}

const user = (id = "u"): Actor => ({ kind: "session", userId: id, userRole: "USER" });
const admin: Actor = { kind: "session", userId: "a", userRole: "ADMIN" };
const owner: Actor = { kind: "session", userId: OWNER, userRole: "USER" };
const key = (scopes: KeyScope[], base: Actor = owner, extra: Partial<Extract<Actor, { kind: "apiKey" }>> = {}): Actor => ({
  kind: "apiKey",
  userId: base.userId,
  userRole: base.userRole,
  apiKeyId: "k",
  scopes,
  ...extra,
});
const repoToken = (repoId: string, access: "READ" | "WRITE" = "WRITE"): Actor => ({
  kind: "repoToken",
  userId: OWNER,
  userRole: "USER",
  repoTokenId: "rt",
  repoId,
  access,
  tokenName: "t",
  tokenPrefix: "dbr_x",
});

describe("Regel 7a: archiviertes Topic", () => {
  it("placeArchived: Projekt archiviert oder genau dieses Topic", () => {
    expect(placeArchived(ctx(), T1)).toBe(true);
    expect(placeArchived(ctx(), T2)).toBe(false);
    expect(placeArchived(ctx(), null)).toBe(false);
    expect(placeArchived(ctx({ archived: true, archivedTopics: [] }), T2)).toBe(true);
    expect(placeArchived(ctx({ archived: true, archivedTopics: [] }), null)).toBe(true);
  });

  it("archiveCap ohne Topic betrifft nur das Projekt", () => {
    expect(archiveCap(ctx())).toBe("MANAGER");
    expect(archiveCap(ctx(), T1)).toBe("VIEWER");
    expect(archiveCap(ctx(), T2)).toBe("MANAGER");
  });

  it("wirksame Rolle im archivierten Topic höchstens VIEWER — für Eigentümer, Admin, Editor, Key", () => {
    for (const a of [owner, admin, user("ed"), key([{ projectId: P, access: "WRITE" }])]) {
      const c = ctx({ projectRole: "EDITOR" });
      expect(effectiveTopicRole(a, c, T1)).toBe("VIEWER");
      expect(effectiveContentRole(a, c, T1)).toBe("VIEWER");
    }
    // Andere Topics und das Projekt selbst bleiben unberührt.
    expect(effectiveTopicRole(owner, ctx(), T2)).toBe("MANAGER");
    expect(effectiveProjectRole(owner, ctx())).toBe("MANAGER");
    expect(effectiveTopicRole(user("ed"), ctx({ projectRole: "EDITOR" }), T2)).toBe("EDITOR");
  });

  it("Leserecht bleibt (sichtbar), ohne Recht weiterhin nichts", () => {
    expect(visibleTopicIds(user("v"), ctx({ projectRole: "VIEWER" }))).toEqual([T1, T2]);
    expect(effectiveTopicRole(user("x"), ctx(), T1)).toBe("NONE");
    expect(visibleTopicIds(user("x"), ctx())).toEqual([]);
  });

  it("Topic-Verwaltung: nur ansehen, wiederherstellen, löschen", () => {
    expect(archiveAllows(ctx(), "change", T1)).toBe(false);
    expect(archiveAllows(ctx(), "view", T1)).toBe(true);
    expect(archiveAllows(ctx(), "lifecycle", T1)).toBe(true);
    expect(archiveAllows(ctx(), "change", T2)).toBe(true);
    // Ohne Topic fragt archiveAllows nur das Projekt.
    expect(archiveAllows(ctx(), "change")).toBe(true);
    // canManageTopic selbst bleibt (Einstellungen ansehen, Wiederherstellen).
    expect(canManageTopic(owner, ctx(), T1)).toBe(true);
  });

  it("canArchiveTopic: Verwalter des Topics über Web; nie per Key; nicht im archivierten Projekt", () => {
    expect(canArchiveTopic(owner, ctx(), T1)).toBe(true);
    expect(canArchiveTopic(admin, ctx(), T2)).toBe(true);
    expect(canArchiveTopic(user("m"), ctx({ topics: { [T2]: "MANAGER" } }), T2)).toBe(true);
    expect(canArchiveTopic(user("ed"), ctx({ projectRole: "EDITOR" }), T2)).toBe(false);
    expect(canArchiveTopic(key([{ projectId: P, access: "WRITE" }]), ctx(), T2)).toBe(false);
    expect(canArchiveTopic(owner, ctx({ archived: true }), T2)).toBe(false);
    expect(canArchiveTopic(owner, ctx({ archived: true }), T1)).toBe(false);
    // Privat: Admin ohne Mitgliedschaft nicht.
    expect(canArchiveTopic(admin, ctx({ isPrivate: true }), T2)).toBe(false);
    // Projekt-Archiv bleibt davon unberührt.
    expect(canArchiveProject(owner, ctx())).toBe(true);
  });

  it("Repos im archivierten Topic: kein Commit, kein Push, Token nur lesen", () => {
    const repo = { kind: "HOSTED" as const, topicId: T1 };
    expect(canCommitToRepo(owner, ctx(), repo)).toBe(false);
    expect(canCommitToRepo(key([{ projectId: P, access: "WRITE" }], owner, { repoWrite: true }), ctx(), repo)).toBe(false);
    expect(canCommitToRepo(owner, ctx(), { kind: "HOSTED", topicId: T2 })).toBe(true);
    expect(gitRepoRole(owner, ctx(), { id: "r", ...repo })).toBe("VIEWER");
    expect(repoTokenRole(repoToken("r"), ctx(), { id: "r", ...repo })).toBe("VIEWER");
    expect(repoTokenRole(repoToken("r"), ctx(), { id: "r", kind: "HOSTED", topicId: T2 })).toBe("EDITOR");
    expect(canCreateRepoToken(owner, ctx(), { id: "r", ...repo }, "WRITE")).toBe(false);
    expect(canCreateRepoToken(owner, ctx(), { id: "r", ...repo }, "READ")).toBe(true);
    expect(canConfigurePushTarget(owner, ctx(), repo)).toBe(false);
    expect(canRunPushTarget(owner, ctx(), repo)).toBe(false);
  });

  it("Sicherung nach GitHub am archivierten Topic: weder einrichten noch auslösen", () => {
    expect(canConfigureGithubBackup(owner, ctx(), T1)).toBe(false);
    expect(canRunGithubBackup(owner, ctx(), T1)).toBe(false);
    expect(canConfigureGithubBackup(owner, ctx(), T2)).toBe(true);
    // Am Projekt (samt Topics) weiter möglich — das Projekt ist nicht archiviert.
    expect(canConfigureGithubBackup(owner, ctx(), null)).toBe(true);
  });

  it("öffentliche Links: keine neuen im archivierten Topic; bestehende laufen weiter; widerrufen geht", () => {
    expect(canSharePublicly(owner, ctx(), T1, { enabled: true })).toBe(false);
    expect(canSharePublicly(owner, ctx(), T2, { enabled: true })).toBe(true);
    expect(publicShareCreatorEntitled({ userId: OWNER, userRole: "USER", blocked: false }, ctx(), T1)).toBe(true);
    expect(canManagePublicShare(owner, ctx(), { createdById: "x", topicId: T1 })).toBe(true);
  });
});

describe("Regel 7b: einzeln archivierte Notiz bzw. Link", () => {
  it("entryArchiveBlocks: alles über Lesen und Merker (changes) gesperrt, Lesen nicht", () => {
    const a = { archived: true };
    expect(entryArchiveBlocks(a, "VIEWER")).toBe(false);
    expect(entryArchiveBlocks(a, "VIEWER", { changes: true })).toBe(true);
    expect(entryArchiveBlocks(a, "EDITOR")).toBe(true);
    expect(entryArchiveBlocks(a, "MANAGER")).toBe(true);
    expect(entryArchiveBlocks({ archived: false }, "EDITOR")).toBe(false);
    expect(entryArchiveBlocks({ archived: false }, "VIEWER", { changes: true })).toBe(false);
  });

  it("canArchiveEntry: wirksam EDITOR am Ort — Web wie Key mit WRITE", () => {
    const c = ctx({ projectRole: "EDITOR" });
    expect(canArchiveEntry(user("ed"), c, null)).toBe(true);
    expect(canArchiveEntry(user("ed"), c, T2)).toBe(true);
    expect(canArchiveEntry(user("v"), ctx({ projectRole: "VIEWER" }), null)).toBe(false);
    expect(canArchiveEntry(key([{ projectId: P, access: "WRITE" }]), c, null)).toBe(true);
    expect(canArchiveEntry(key([{ projectId: P, access: "READ" }]), c, null)).toBe(false);
    expect(canArchiveEntry(repoToken("r"), c, null)).toBe(false);
    // Topic gehört nicht zum Projekt.
    expect(canArchiveEntry(owner, c, "fremd")).toBe(false);
  });

  it("übergeordnetes Archiv hat Vorrang: im archivierten Topic/Projekt einzeln nichts", () => {
    expect(canArchiveEntry(owner, ctx(), T1)).toBe(false);
    expect(canArchiveEntry(admin, ctx(), T1)).toBe(false);
    expect(canArchiveEntry(owner, ctx({ archived: true, archivedTopics: [] }), null)).toBe(false);
    expect(canArchiveEntry(owner, ctx({ archived: true, archivedTopics: [] }), T2)).toBe(false);
    // Nach dem Wiederherstellen des Orts wieder.
    expect(canArchiveEntry(owner, ctx({ archivedTopics: [] }), T1)).toBe(true);
  });
});
