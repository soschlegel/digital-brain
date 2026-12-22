import { describe, expect, it } from "vitest";

import {
  archiveAllows,
  archiveCap,
  atLeast,
  canAdministrate,
  canArchiveProject,
  canCommitToRepo,
  canConfigureGithubBackup,
  canDeletePrivateProjectAsAdmin,
  canLoadFileFromUrl,
  canCreateProject,
  canCreateTopic,
  canManageProject,
  canManageTopic,
  canOverseePrivateProjects,
  canRunGithubBackup,
  canSeeProject,
  canSetProjectPrivacy,
  canUseTransfer,
  effectiveContentRole,
  effectiveProjectRole,
  effectiveTopicRole,
  memberContentRole,
  keyMayCommitToRepos,
  keyMayCreateTopics,
  keyTopicCap,
  maxRole,
  minRole,
  scopeCap,
  transferAccessOf,
  visibleTopicIds,
} from "@/lib/access/rules";
import type { Actor, KeyScope, MemberRole, ProjectAccessContext, TransferAccess } from "@/lib/access/types";

const P = "p1";
const T1 = "t1";
const T2 = "t2";
const OWNER = "owner";

function ctx(opts: { projectRole?: MemberRole | null; topics?: Record<string, MemberRole>; isPrivate?: boolean; archived?: boolean; archivedTopics?: string[] } = {}): ProjectAccessContext {
  return {
    projectId: P,
    ownerId: OWNER,
    isPrivate: opts.isPrivate ?? false,
    archived: opts.archived ?? false,
    archivedTopicIds: opts.archivedTopics ?? [],
    projectRole: opts.projectRole ?? null,
    topicRoles: new Map(Object.entries(opts.topics ?? {})),
    topicIds: [T1, T2],
  };
}

const user = (id = "u"): Actor => ({ kind: "session", userId: id, userRole: "USER" });
const admin: Actor = { kind: "session", userId: "a", userRole: "ADMIN" };
const owner: Actor = { kind: "session", userId: OWNER, userRole: "USER" };
const key = (scopes: KeyScope[], base: Actor = user()): Actor => ({
  kind: "apiKey",
  userId: base.userId,
  userRole: base.userRole,
  apiKeyId: "k",
  scopes,
});

describe("Rollen-Helfer", () => {
  it("ordnet NONE < VIEWER < EDITOR < MANAGER", () => {
    expect(atLeast("MANAGER", "EDITOR")).toBe(true);
    expect(atLeast("VIEWER", "EDITOR")).toBe(false);
    expect(atLeast("NONE", "NONE")).toBe(true);
    expect(minRole("EDITOR", "VIEWER")).toBe("VIEWER");
    expect(maxRole("NONE", "MANAGER")).toBe("MANAGER");
  });

  it("Scope-Obergrenzen: READ → VIEWER, WRITE → EDITOR", () => {
    expect(scopeCap("READ")).toBe("VIEWER");
    expect(scopeCap("WRITE")).toBe("EDITOR");
  });
});

describe("Regel 1: Admin und Eigentümer", () => {
  it("Admin hat überall MANAGER, auch ohne Mitgliedschaft und trotz Topic-NONE", () => {
    const c = ctx({ topics: { [T1]: "NONE" } });
    expect(effectiveProjectRole(admin, c)).toBe("MANAGER");
    expect(effectiveTopicRole(admin, c, T1)).toBe("MANAGER");
    expect(canManageProject(admin, c)).toBe(true);
  });

  it("Eigentümer hat überall MANAGER", () => {
    const c = ctx({ projectRole: "VIEWER", topics: { [T2]: "NONE" } });
    expect(effectiveProjectRole(owner, c)).toBe("MANAGER");
    expect(effectiveTopicRole(owner, c, T2)).toBe("MANAGER");
    expect(canManageTopic(owner, c, T2)).toBe(true);
  });
});

describe("Regel 2/3: Topic-Rolle vor Projekt-Rolle", () => {
  it("ohne Topic-Rolle gilt die Projekt-Rolle", () => {
    const c = ctx({ projectRole: "EDITOR" });
    expect(effectiveTopicRole(user(), c, T1)).toBe("EDITOR");
    expect(effectiveContentRole(user(), c, null)).toBe("EDITOR");
  });

  it("Topic-Rolle darf höher sein", () => {
    const c = ctx({ projectRole: "VIEWER", topics: { [T1]: "MANAGER" } });
    expect(effectiveTopicRole(user(), c, T1)).toBe("MANAGER");
    expect(effectiveTopicRole(user(), c, T2)).toBe("VIEWER");
    expect(canManageTopic(user(), c, T1)).toBe(true);
    expect(canManageTopic(user(), c, T2)).toBe(false);
    expect(canManageProject(user(), c)).toBe(false);
  });

  it("Topic-Rolle NONE sperrt ein Topic trotz Projekt-Rolle", () => {
    const c = ctx({ projectRole: "MANAGER", topics: { [T1]: "NONE" } });
    expect(effectiveTopicRole(user(), c, T1)).toBe("NONE");
    expect(visibleTopicIds(user(), c)).toEqual([T2]);
    expect(canSeeProject(user(), c)).toBe(true);
    expect(canManageTopic(user(), c, T1)).toBe(false);
  });

  it("unbekanntes Topic: NONE, auch für Admins", () => {
    expect(effectiveTopicRole(admin, ctx(), "fremd")).toBe("NONE");
  });
});

describe("Regel 4: nur Topic-Mitglied", () => {
  const c = ctx({ topics: { [T2]: "VIEWER" } });

  it("sieht das Projekt, aber keine Inhalte direkt am Projekt", () => {
    expect(canSeeProject(user(), c)).toBe(true);
    expect(effectiveProjectRole(user(), c)).toBe("NONE");
    expect(effectiveContentRole(user(), c, undefined)).toBe("NONE");
  });

  it("sieht genau seine Topics", () => {
    expect(visibleTopicIds(user(), c)).toEqual([T2]);
    expect(effectiveTopicRole(user(), c, T1)).toBe("NONE");
  });

  it("Nicht-Mitglied sieht nichts", () => {
    expect(canSeeProject(user(), ctx())).toBe(false);
    expect(visibleTopicIds(user(), ctx())).toEqual([]);
  });

  it("nur Topic-NONE-Eintrag macht nichts sichtbar", () => {
    expect(canSeeProject(user(), ctx({ topics: { [T1]: "NONE" } }))).toBe(false);
  });
});

describe("Regel 5: API-Keys", () => {
  it("Key ohne Scope hat keinen Zugriff — auch für Admins", () => {
    const c = ctx({ projectRole: "MANAGER" });
    expect(effectiveProjectRole(key([]), c)).toBe("NONE");
    expect(effectiveTopicRole(key([]), c, T1)).toBe("NONE");
    expect(canSeeProject(key([]), c)).toBe(false);
    expect(effectiveProjectRole(key([], admin), c)).toBe("NONE");
  });

  it("Minimum aus Nutzerrecht und Scope", () => {
    const k = key([{ projectId: P, access: "WRITE" }]);
    expect(effectiveProjectRole(k, ctx({ projectRole: "MANAGER" }))).toBe("EDITOR");
    expect(effectiveProjectRole(k, ctx({ projectRole: "VIEWER" }))).toBe("VIEWER");
    expect(effectiveProjectRole(key([{ projectId: P, access: "READ" }]), ctx({ projectRole: "EDITOR" }))).toBe("VIEWER");
  });

  it("Key eines Nutzers ohne Recht bleibt ohne Recht", () => {
    expect(effectiveProjectRole(key([{ projectId: P, access: "WRITE" }]), ctx())).toBe("NONE");
  });

  it("Projekt-Scope gilt für alle Topics", () => {
    const k = key([{ projectId: P, access: "READ" }]);
    const c = ctx({ projectRole: "EDITOR" });
    expect(effectiveTopicRole(k, c, T1)).toBe("VIEWER");
    expect(effectiveTopicRole(k, c, T2)).toBe("VIEWER");
    expect(keyTopicCap(k, P, T1)).toBe("VIEWER");
  });

  it("Projekt-Scope hebt eine Topic-Rolle NONE nicht auf", () => {
    const k = key([{ projectId: P, access: "WRITE" }]);
    const c = ctx({ projectRole: "EDITOR", topics: { [T1]: "NONE" } });
    expect(effectiveTopicRole(k, c, T1)).toBe("NONE");
  });

  it("Topic-Scope gilt nur für dieses Topic, nicht fürs Projekt", () => {
    const k = key([{ topicId: T1, access: "WRITE" }]);
    const c = ctx({ projectRole: "MANAGER" });
    expect(effectiveTopicRole(k, c, T1)).toBe("EDITOR");
    expect(effectiveTopicRole(k, c, T2)).toBe("NONE");
    expect(effectiveProjectRole(k, c)).toBe("NONE");
    expect(visibleTopicIds(k, c)).toEqual([T1]);
    expect(canSeeProject(k, c)).toBe(true);
  });

  it("bei Projekt- und Topic-Scope zählt das Höhere", () => {
    const k = key([
      { projectId: P, access: "READ" },
      { topicId: T1, access: "WRITE" },
    ]);
    const c = ctx({ projectRole: "MANAGER" });
    expect(effectiveTopicRole(k, c, T1)).toBe("EDITOR");
    expect(effectiveTopicRole(k, c, T2)).toBe("VIEWER");
  });

  it("Scope eines anderen Projekts zählt nicht", () => {
    expect(effectiveProjectRole(key([{ projectId: "anderes", access: "WRITE" }]), ctx({ projectRole: "EDITOR" }))).toBe("NONE");
  });

  it("Verwaltung ist über Keys nie möglich — auch für Eigentümer und Admins", () => {
    const c = ctx();
    const ownerKey = key([{ projectId: P, access: "WRITE" }], owner);
    const adminKey = key([{ projectId: P, access: "WRITE" }], admin);
    expect(effectiveProjectRole(ownerKey, c)).toBe("EDITOR");
    expect(canManageProject(ownerKey, c)).toBe(false);
    expect(canManageTopic(adminKey, c, T1)).toBe(false);
    expect(canAdministrate(adminKey)).toBe(false);
    expect(canCreateProject(ownerKey)).toBe(false);
  });
});

describe("Instanzverwaltung", () => {
  it("nur Admin über Web", () => {
    expect(canAdministrate(admin)).toBe(true);
    expect(canAdministrate(user())).toBe(false);
    expect(canCreateProject(user())).toBe(true);
  });
});

describe("Transfer-Ablage (eigenes Key-Recht, unabhängig von Scopes)", () => {
  it("Web-Sitzung darf alles, API-Key nur nach seinem Transfer-Recht; Verwalten nie über Keys", () => {
    for (const action of ["send", "read", "manage"] as const) expect(canUseTransfer(user(), action)).toBe(true);
    const withTransfer = (transfer: TransferAccess, scopes: KeyScope[] = []): Actor => ({
      ...(key(scopes) as Extract<Actor, { kind: "apiKey" }>),
      transfer,
    });
    // fehlendes Recht = aus, auch mit WRITE-Scope
    expect(canUseTransfer(key([{ projectId: P, access: "WRITE" }]), "send")).toBe(false);
    expect(transferAccessOf(key([]))).toBe("NONE");
    expect(canUseTransfer(withTransfer("NONE", [{ projectId: P, access: "WRITE" }]), "send")).toBe(false);
    expect(canUseTransfer(withTransfer("SEND"), "send")).toBe(true);
    expect(canUseTransfer(withTransfer("SEND"), "read")).toBe(false);
    expect(canUseTransfer(withTransfer("READ_SEND"), "read")).toBe(true);
    expect(canUseTransfer(withTransfer("READ_SEND"), "send")).toBe(true);
    expect(canUseTransfer(withTransfer("READ_SEND"), "manage")).toBe(false);
    expect(transferAccessOf(admin)).toBe("READ_SEND");
  });
});

describe("Topics anlegen (enge Ausnahme von Regel 5)", () => {
  const withSwitch = (scopes: KeyScope[], base: Actor = user(), on = true): Actor => ({
    ...(key(scopes, base) as Extract<Actor, { kind: "apiKey" }>),
    topicCreate: on,
  });
  it("Web: Projekt-Manager; Key: Schalter + Projekt-WRITE + Verwaltungsrecht des Nutzers", () => {
    expect(canCreateTopic(user(), ctx({ projectRole: "MANAGER" }))).toBe(true);
    expect(canCreateTopic(user(), ctx({ projectRole: "EDITOR" }))).toBe(false);
    const write: KeyScope[] = [{ projectId: P, access: "WRITE" }];
    expect(canCreateTopic(withSwitch(write), ctx({ projectRole: "MANAGER" }))).toBe(true);
    expect(canCreateTopic(withSwitch(write, owner), ctx())).toBe(true);
    // ohne Schalter, nur READ, nur Topic-Scope, Nutzer nur Editor → nein
    expect(canCreateTopic(withSwitch(write, user(), false), ctx({ projectRole: "MANAGER" }))).toBe(false);
    expect(canCreateTopic(key(write), ctx({ projectRole: "MANAGER" }))).toBe(false);
    expect(canCreateTopic(withSwitch([{ projectId: P, access: "READ" }]), ctx({ projectRole: "MANAGER" }))).toBe(false);
    expect(canCreateTopic(withSwitch([{ topicId: T1, access: "WRITE" }]), ctx({ projectRole: "MANAGER" }))).toBe(false);
    expect(canCreateTopic(withSwitch(write), ctx({ projectRole: "EDITOR" }))).toBe(false);
    // Admin: in offenen Projekten ja, in privaten nicht (Regel 1)
    expect(canCreateTopic(withSwitch(write, admin), ctx())).toBe(true);
    expect(canCreateTopic(withSwitch(write, admin), ctx({ isPrivate: true }))).toBe(false);
    // Werkzeugliste
    expect(keyMayCreateTopics(withSwitch(write))).toBe(true);
    expect(keyMayCreateTopics(withSwitch([{ topicId: T1, access: "WRITE" }]))).toBe(false);
    expect(keyMayCreateTopics(key(write))).toBe(false);
  });
});

describe("Regel 5b: Commit in ein Repo per Key (enge Ausnahme)", () => {
  const withRepoWrite = (scopes: KeyScope[], base: Actor = user(), on = true): Actor => ({
    ...(key(scopes, base) as Extract<Actor, { kind: "apiKey" }>),
    repoWrite: on,
  });
  const hosted = (topicId: string | null = null) => ({ kind: "HOSTED" as const, topicId });
  const mirror = (topicId: string | null = null) => ({ kind: "MIRROR" as const, topicId });

  it("Web-Sitzung: wie Push — EDITOR am Ort, nur HOSTED", () => {
    expect(canCommitToRepo(user(), ctx({ projectRole: "EDITOR" }), hosted())).toBe(true);
    expect(canCommitToRepo(user(), ctx({ projectRole: "VIEWER" }), hosted())).toBe(false);
    expect(canCommitToRepo(user(), ctx({ projectRole: "EDITOR" }), mirror())).toBe(false);
    expect(canCommitToRepo(owner, ctx(), hosted(T1))).toBe(true);
  });

  it("Key: Schalter + wirksam EDITOR + HOSTED + nicht archiviert — alles zugleich", () => {
    const write: KeyScope[] = [{ projectId: P, access: "WRITE" }];
    const editor = ctx({ projectRole: "EDITOR" });
    expect(canCommitToRepo(withRepoWrite(write), editor, hosted())).toBe(true);
    // ohne Schalter (auch nicht gesetzt) → nein, obwohl Push per Git-HTTP ginge
    expect(canCommitToRepo(withRepoWrite(write, user(), false), editor, hosted())).toBe(false);
    expect(canCommitToRepo(key(write), editor, hosted())).toBe(false);
    // Schalter, aber nur READ-Scope → nein
    expect(canCommitToRepo(withRepoWrite([{ projectId: P, access: "READ" }]), editor, hosted())).toBe(false);
    // Schalter + WRITE-Scope, Nutzer nur VIEWER → nein
    expect(canCommitToRepo(withRepoWrite(write), ctx({ projectRole: "VIEWER" }), hosted())).toBe(false);
    // Spiegel → nein
    expect(canCommitToRepo(withRepoWrite(write), editor, mirror())).toBe(false);
    // archiviert → nein, auch für den Eigentümer
    expect(canCommitToRepo(withRepoWrite(write, owner), ctx({ archived: true }), hosted())).toBe(false);
  });

  it("Topic-Scope deckt Repos im Topic, nicht am Projekt; Projekt-Scope deckt alle Topics", () => {
    const topicWrite = withRepoWrite([{ topicId: T1, access: "WRITE" }]);
    const editor = ctx({ projectRole: "EDITOR" });
    expect(canCommitToRepo(topicWrite, editor, hosted(T1))).toBe(true);
    expect(canCommitToRepo(topicWrite, editor, hosted(T2))).toBe(false);
    expect(canCommitToRepo(topicWrite, editor, hosted(null))).toBe(false);
    expect(canCommitToRepo(withRepoWrite([{ projectId: P, access: "WRITE" }]), editor, hosted(T2))).toBe(true);
    // Topic-Rolle NONE schlägt die Projekt-Rolle (Regel 2)
    expect(canCommitToRepo(withRepoWrite([{ projectId: P, access: "WRITE" }]), ctx({ projectRole: "EDITOR", topics: { [T1]: "NONE" } }), hosted(T1))).toBe(false);
    // fremdes Topic
    expect(canCommitToRepo(withRepoWrite([{ projectId: P, access: "WRITE" }]), editor, hosted("fremd"))).toBe(false);
    // privates Projekt: Admin ohne Mitgliedschaft nicht
    expect(canCommitToRepo(withRepoWrite([{ projectId: P, access: "WRITE" }], admin), ctx({ isPrivate: true }), hosted())).toBe(false);
    expect(canCommitToRepo(withRepoWrite([{ projectId: P, access: "WRITE" }], admin), ctx(), hosted())).toBe(true);
  });

  it("Werkzeugliste: Schalter und irgendein WRITE-Scope", () => {
    expect(keyMayCommitToRepos(withRepoWrite([{ topicId: T1, access: "WRITE" }]))).toBe(true);
    expect(keyMayCommitToRepos(withRepoWrite([{ projectId: P, access: "READ" }]))).toBe(false);
    expect(keyMayCommitToRepos(key([{ projectId: P, access: "WRITE" }]))).toBe(false);
    expect(keyMayCommitToRepos(user())).toBe(true);
  });
});

describe("Regel 5c: Datei von einer Adresse laden lassen", () => {
  const withUrl = (scopes: KeyScope[], on = true): Actor => ({ ...(key(scopes) as Extract<Actor, { kind: "apiKey" }>), fileFromUrl: on });
  const write: KeyScope[] = [{ topicId: T1, access: "WRITE" }];
  const on = { pageFetchEnabled: true };
  const off = { pageFetchEnabled: false };

  it("nur mit Schalter am Key, eingeschaltetem Abruf der Instanz und WRITE-Scope", () => {
    expect(canLoadFileFromUrl(withUrl(write), on)).toBe(true);
    // Instanz-Schalter aus → nein, auch mit Schalter am Key
    expect(canLoadFileFromUrl(withUrl(write), off)).toBe(false);
    // Schalter am Key aus bzw. nicht gesetzt → nein
    expect(canLoadFileFromUrl(withUrl(write, false), on)).toBe(false);
    expect(canLoadFileFromUrl(key(write), on)).toBe(false);
    // nur Lese-Scopes → nein (nichts zu speichern)
    expect(canLoadFileFromUrl(withUrl([{ projectId: P, access: "READ" }]), on)).toBe(false);
    expect(canLoadFileFromUrl(withUrl([]), on)).toBe(false);
  });

  it("Web-Sitzungen haben diesen Weg nicht", () => {
    expect(canLoadFileFromUrl(user(), on)).toBe(false);
    expect(canLoadFileFromUrl(admin, on)).toBe(false);
  });
});

describe("Private Projekte: Admin ohne Sonderrechte", () => {
  const priv = (opts: Parameters<typeof ctx>[0] = {}) => ctx({ ...opts, isPrivate: true });

  it("Admin ohne Mitgliedschaft sieht nichts — weder Projekt noch Topics", () => {
    const c = priv();
    expect(effectiveProjectRole(admin, c)).toBe("NONE");
    expect(effectiveTopicRole(admin, c, T1)).toBe("NONE");
    expect(visibleTopicIds(admin, c)).toEqual([]);
    expect(canSeeProject(admin, c)).toBe(false);
    expect(canManageProject(admin, c)).toBe(false);
    expect(canManageTopic(admin, c, T1)).toBe(false);
  });

  it("nicht privates Projekt: Admin wie bisher überall MANAGER", () => {
    expect(effectiveProjectRole(admin, ctx())).toBe("MANAGER");
    expect(canSeeProject(admin, ctx())).toBe(true);
  });

  it("Admin als Mitglied: genau seine eingetragene Rolle", () => {
    const c = priv({ projectRole: "VIEWER" });
    expect(effectiveProjectRole(admin, c)).toBe("VIEWER");
    expect(effectiveTopicRole(admin, c, T1)).toBe("VIEWER");
    expect(canManageProject(admin, c)).toBe(false);
    expect(canSeeProject(admin, c)).toBe(true);
  });

  it("Admin mit Topic-Rollen: nur diese Topics, Topic-NONE gilt auch für ihn", () => {
    const onlyTopic = priv({ topics: { [T2]: "EDITOR" } });
    expect(visibleTopicIds(admin, onlyTopic)).toEqual([T2]);
    expect(effectiveProjectRole(admin, onlyTopic)).toBe("NONE");
    expect(effectiveTopicRole(admin, onlyTopic, T2)).toBe("EDITOR");
    const blocked = priv({ projectRole: "MANAGER", topics: { [T1]: "NONE" } });
    expect(effectiveTopicRole(admin, blocked, T1)).toBe("NONE");
    expect(canManageProject(admin, blocked)).toBe(true);
  });

  it("Admin als Eigentümer: überall MANAGER", () => {
    const adminOwner: Actor = { kind: "session", userId: OWNER, userRole: "ADMIN" };
    const c = priv({ topics: { [T1]: "NONE" } });
    expect(effectiveProjectRole(adminOwner, c)).toBe("MANAGER");
    expect(effectiveTopicRole(adminOwner, c, T1)).toBe("MANAGER");
  });

  it("Eigentümer und gewöhnliche Mitglieder unverändert", () => {
    expect(effectiveProjectRole(owner, priv())).toBe("MANAGER");
    expect(effectiveTopicRole(user(), priv({ projectRole: "EDITOR" }), T1)).toBe("EDITOR");
    expect(canSeeProject(user(), priv())).toBe(false);
  });

  it("API-Key eines Admins: ohne Mitgliedschaft nichts, trotz Scope", () => {
    const k = key([{ projectId: P, access: "WRITE" }], admin);
    expect(effectiveProjectRole(k, priv())).toBe("NONE");
    expect(canSeeProject(k, priv())).toBe(false);
    expect(effectiveProjectRole(k, priv({ projectRole: "MANAGER" }))).toBe("EDITOR");
  });

  it("memberContentRole bleibt: Admin zählt ohnehin als Nutzer", () => {
    expect(memberContentRole(admin, priv(), null)).toBe("NONE");
    expect(memberContentRole(admin, priv({ projectRole: "EDITOR" }), null)).toBe("EDITOR");
  });

  it("Privat schalten: nur der Eigentümer über Web — kein Manager, kein Admin, kein Key", () => {
    expect(canSetProjectPrivacy(owner, ctx())).toBe(true);
    expect(canSetProjectPrivacy(owner, priv())).toBe(true);
    expect(canSetProjectPrivacy(user(), priv({ projectRole: "MANAGER" }))).toBe(false);
    expect(canSetProjectPrivacy(admin, ctx())).toBe(false);
    expect(canSetProjectPrivacy(key([{ projectId: P, access: "WRITE" }], owner), priv())).toBe(false);
  });

  it("Admin darf private Projekte auflisten und ohne Einblick löschen — nur private, nur über Web", () => {
    expect(canOverseePrivateProjects(admin)).toBe(true);
    expect(canOverseePrivateProjects(user())).toBe(false);
    expect(canOverseePrivateProjects(key([], admin))).toBe(false);
    expect(canDeletePrivateProjectAsAdmin(admin, priv())).toBe(true);
    expect(canDeletePrivateProjectAsAdmin(admin, ctx())).toBe(false);
    expect(canDeletePrivateProjectAsAdmin(owner, priv())).toBe(false);
    expect(canDeletePrivateProjectAsAdmin(key([], admin), priv())).toBe(false);
  });
});

describe("Sicherung nach GitHub", () => {
  it("einrichten: Verwalter des Ortes über Web, Topic nach Regel 2", () => {
    expect(canConfigureGithubBackup(owner, ctx(), null)).toBe(true);
    expect(canConfigureGithubBackup(user(), ctx({ projectRole: "MANAGER" }), null)).toBe(true);
    expect(canConfigureGithubBackup(user(), ctx({ projectRole: "EDITOR" }), null)).toBe(false);
    expect(canConfigureGithubBackup(user(), ctx({ projectRole: "EDITOR", topics: { [T1]: "MANAGER" } }), T1)).toBe(true);
    expect(canConfigureGithubBackup(user(), ctx({ projectRole: "MANAGER", topics: { [T1]: "VIEWER" } }), T1)).toBe(false);
    expect(canConfigureGithubBackup(admin, ctx(), T2)).toBe(true);
    expect(canConfigureGithubBackup(owner, ctx(), "fremd")).toBe(false);
  });

  it("einrichten: nie über einen API-Key, auch nicht mit WRITE-Scope des Eigentümers", () => {
    expect(canConfigureGithubBackup(key([{ projectId: P, access: "WRITE" }], owner), ctx(), null)).toBe(false);
  });

  it("einrichten im privaten Projekt: nur der Eigentümer — kein Manager, kein Admin", () => {
    expect(canConfigureGithubBackup(owner, ctx({ isPrivate: true }), T1)).toBe(true);
    expect(canConfigureGithubBackup(user(), ctx({ isPrivate: true, projectRole: "MANAGER" }), null)).toBe(false);
    expect(canConfigureGithubBackup(user(), ctx({ isPrivate: true, topics: { [T1]: "MANAGER" } }), T1)).toBe(false);
    expect(canConfigureGithubBackup(admin, ctx({ isPrivate: true }), null)).toBe(false);
  });

  it("auslösen: ab EDITOR, per Key nur mit WRITE-Scope", () => {
    expect(canRunGithubBackup(user(), ctx({ projectRole: "EDITOR" }), null)).toBe(true);
    expect(canRunGithubBackup(user(), ctx({ projectRole: "VIEWER" }), null)).toBe(false);
    expect(canRunGithubBackup(user(), ctx({ projectRole: "VIEWER", topics: { [T1]: "EDITOR" } }), T1)).toBe(true);
    const editor = user("e");
    const c = ctx({ projectRole: "EDITOR" });
    expect(canRunGithubBackup(key([{ projectId: P, access: "WRITE" }], editor), c, T1)).toBe(true);
    expect(canRunGithubBackup(key([{ projectId: P, access: "READ" }], editor), c, T1)).toBe(false);
    expect(canRunGithubBackup(key([{ topicId: T2, access: "WRITE" }], editor), c, T1)).toBe(false);
    expect(canRunGithubBackup(owner, ctx(), "fremd")).toBe(false);
  });
});
describe("Regel 7: archiviertes Projekt", () => {
  const archived = (o: Parameters<typeof ctx>[0] = {}) => ctx({ ...o, archived: true });

  it("Obergrenze VIEWER für jeden Akteur, unabhängig von der Rolle", () => {
    expect(archiveCap(archived())).toBe("VIEWER");
    expect(archiveCap(ctx())).toBe("MANAGER");
    for (const a of [owner, admin, user("m")]) {
      const c = archived({ projectRole: "MANAGER" });
      expect(effectiveProjectRole(a, c)).toBe("VIEWER");
      expect(effectiveTopicRole(a, c, T1)).toBe("VIEWER");
      expect(effectiveContentRole(a, c, null)).toBe("VIEWER");
    }
    const k = key([{ projectId: P, access: "WRITE" }], owner);
    expect(effectiveProjectRole(k, archived())).toBe("VIEWER");
    expect(effectiveTopicRole(k, archived(), T2)).toBe("VIEWER");
  });

  it("niedrigere Rechte bleiben, wie sie sind (Lesen bleibt Lesen, kein Zugriff bleibt kein Zugriff)", () => {
    expect(effectiveProjectRole(user(), archived({ projectRole: "VIEWER" }))).toBe("VIEWER");
    expect(effectiveTopicRole(user(), archived({ projectRole: "EDITOR", topics: { [T1]: "NONE" } }), T1)).toBe("NONE");
    expect(canSeeProject(user(), archived())).toBe(false);
    expect(canSeeProject(user(), archived({ projectRole: "EDITOR" }))).toBe(true);
    expect(visibleTopicIds(user(), archived({ projectRole: "VIEWER" }))).toEqual([T1, T2]);
  });

  it("Schreibende Regeln: Topics anlegen, Sicherung einrichten/auslösen, Privat-Schalter gesperrt", () => {
    expect(canCreateTopic(owner, archived())).toBe(false);
    expect(canCreateTopic({ ...key([{ projectId: P, access: "WRITE" }], owner), topicCreate: true } as Actor, archived())).toBe(false);
    expect(canConfigureGithubBackup(owner, archived(), null)).toBe(false);
    expect(canRunGithubBackup(owner, archived(), null)).toBe(false);
    expect(canSetProjectPrivacy(owner, archived())).toBe(false);
    expect(canSetProjectPrivacy(owner, ctx())).toBe(true);
  });

  it("Verwaltung: nur ansehen, wiederherstellen/löschen — ändern gesperrt", () => {
    expect(archiveAllows(archived(), "change")).toBe(false);
    expect(archiveAllows(archived(), "view")).toBe(true);
    expect(archiveAllows(archived(), "lifecycle")).toBe(true);
    expect(archiveAllows(ctx(), "change")).toBe(true);
    // Verwaltungsrecht selbst bleibt (Einstellungsseiten sichtbar).
    expect(canManageProject(owner, archived())).toBe(true);
  });

  it("Wer archivieren darf: Verwaltende über Web; privat nur der Eigentümer; nie per Key", () => {
    expect(canArchiveProject(owner, ctx())).toBe(true);
    expect(canArchiveProject(user("m"), ctx({ projectRole: "MANAGER" }))).toBe(true);
    expect(canArchiveProject(user("e"), ctx({ projectRole: "EDITOR" }))).toBe(false);
    expect(canArchiveProject(admin, ctx())).toBe(true);
    expect(canArchiveProject(admin, ctx({ isPrivate: true }))).toBe(false);
    expect(canArchiveProject(user("m"), ctx({ isPrivate: true, projectRole: "MANAGER" }))).toBe(false);
    expect(canArchiveProject(owner, ctx({ isPrivate: true }))).toBe(true);
    expect(canArchiveProject(key([{ projectId: P, access: "WRITE" }], owner), ctx())).toBe(false);
    // Wiederherstellen gilt dieselbe Regel.
    expect(canArchiveProject(owner, archived())).toBe(true);
  });

  it("memberContentRole folgt der Obergrenze (keine Erinnerungen als Bearbeiter)", () => {
    expect(memberContentRole(owner, archived(), null)).toBe("VIEWER");
  });
});
