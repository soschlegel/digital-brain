/**
 * Datenbank-Helfer der Rechteprüfung: laden den Kontext aus der Datenbank
 * und entscheiden über die reinen Regeln (rules.ts). Die einzige Stelle,
 * die Mitgliedschafts-Tabellen für Rechtefragen liest.
 */
import type { MemberRole, Prisma, Project, Topic } from "@/lib/generated/prisma/client";
import { cache } from "react";

import { AccessDeniedError, ArchivedEntryError, ArchivedProjectError, ArchivedTopicError, NotFoundError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";

import {
  archiveAllows,
  atLeast,
  canArchiveEntry,
  canArchiveProject,
  canArchiveTopic,
  entryArchiveBlocks,
  placeArchived,
  canCommitToRepo,
  canCreateRepoToken,
  canManageAllRepoTokens,
  canManageRepoToken,
  gitRepoRole,
  type RepoTokenRepo,
  canCreateTopic,
  canManageProject,
  canManagePublicShare,
  canSeePublicShareAddress,
  canManageTopic,
  canSharePublicly,
  canConfigureGithubBackup,
  canConfigurePushTarget,
  canPullFromPushTarget,
  canRunPushTarget,
  publicShareCreatorEntitled,
  canDeletePrivateProjectAsAdmin,
  canRunGithubBackup,
  canExportContent,
  canOverseePrivateProjects,
  canSeeProject,
  canSetProjectPrivacy,
  canUseTransfer,
  effectiveContentRole,
  effectiveProjectRole,
  effectiveTopicRole,
  roleRank,
  userProjectRole,
  userTopicRole,
  visibleTopicIds,
  type ManageAction,
  type RepoKindForAccess,
  type TransferAction,
} from "./rules";
import type { Actor, ProjectAccessContext, ScopeAccess } from "./types";

type ProjectWithTopics = Project & { topics: Topic[] };

type LoadedProject = { project: ProjectWithTopics; ctx: ProjectAccessContext };

/** Was ein Projekt für den Kontext mitbringen muss (Zeile aus Prisma, Felder wie geladen). */
type ContextSource = { id: string; ownerId: string; isPrivate: boolean; archivedAt: Date | null; topics: ReadonlyArray<{ id: string; archivedAt: Date | null }> };

/**
 * Kontext aus einer geladenen Projektzeile — die eine Stelle, die festlegt,
 * wie aus Datenbankfeldern die Eingaben der Regeln werden (`archived` aus
 * `archivedAt`, `topicIds` und `archivedTopicIds` aus den Topics).
 * `topicRoles` übernimmt der Aufrufer unverändert.
 */
function buildContext(p: ContextSource, projectRole: MemberRole | null, topicRoles: ReadonlyMap<string, MemberRole>): ProjectAccessContext {
  return {
    projectId: p.id,
    ownerId: p.ownerId,
    isPrivate: p.isPrivate,
    archived: p.archivedAt !== null,
    archivedTopicIds: p.topics.filter((t) => t.archivedAt !== null).map((t) => t.id),
    projectRole,
    topicRoles,
    topicIds: p.topics.map((t) => t.id),
  };
}

/** Topic-Rollen eines Nutzers, beschränkt auf die Topics dieses Projekts (für Abfragen über mehrere Projekte). */
function topicRolesIn(topics: ReadonlyArray<{ id: string }>, roles: ReadonlyMap<string, MemberRole>): Map<string, MemberRole> {
  return new Map(topics.filter((t) => roles.has(t.id)).map((t) => [t.id, roles.get(t.id)!]));
}

/**
 * Leserecht an einem Ort eines geladenen Projekts: Topic gehört nicht zum
 * Projekt oder wirksame Rolle unter VIEWER → NotFoundError (keine Auskunft
 * über Existenz). Liefert die wirksame Rolle. Die Archiv-Regel prüft der
 * Aufrufer selbst, weil sie je Frage anders greift.
 */
function readableRole(actor: Actor, ctx: ProjectAccessContext, topicId: string | null | undefined): MemberRole {
  if (topicId && !ctx.topicIds.includes(topicId)) throw new NotFoundError();
  const role = effectiveContentRole(actor, ctx, topicId);
  if (!atLeast(role, "VIEWER")) throw new NotFoundError();
  return role;
}

/** Kontext laden und Leserecht am Ort verlangen (`readableRole`); unbekanntes Projekt → NotFoundError. */
async function loadReadable(actor: Actor, target: ContentTarget, db: Db = prisma): Promise<{ ctx: ProjectAccessContext; role: MemberRole }> {
  const loaded = await loadProjectContext(actor, target.projectId, db);
  if (!loaded) throw new NotFoundError();
  return { ctx: loaded.ctx, role: readableRole(actor, loaded.ctx, target.topicId) };
}

/**
 * Kontext für ein Projekt; null, wenn es das Projekt nicht gibt.
 *
 * Ohne eigene Verbindung (`db`) gilt das Ergebnis wie bei
 * `listVisibleProjects` für eine Seitendarstellung je Akteur-Objekt und
 * Projekt; außerhalb einer Darstellung wird immer frisch geladen. Mit `db`
 * (Transaktion) nie gemerkt: Dort zählt der Stand der Transaktion.
 */
export async function loadProjectContext(actor: Actor, projectId: string, db: Db = prisma): Promise<LoadedProject | null> {
  if (db === prisma) return projectContextOfRender(actor, projectId);
  return loadProjectContextFrom(db, actor, projectId);
}

const projectContextOfRender = cache((actor: Actor, projectId: string) => loadProjectContextFrom(prisma, actor, projectId));

async function loadProjectContextFrom(db: Db, actor: Actor, projectId: string): Promise<LoadedProject | null> {
  const project = await db.project.findUnique({
    where: { id: projectId },
    include: {
      topics: { orderBy: { name: "asc" } },
      members: { where: { userId: actor.userId }, select: { role: true } },
    },
  });
  if (!project) return null;
  const topicMembers = await db.topicMember.findMany({
    where: { userId: actor.userId, topic: { projectId } },
    select: { topicId: true, role: true },
  });
  const { members, ...rest } = project;
  return {
    project: rest,
    ctx: buildContext(project, members[0]?.role ?? null, new Map(topicMembers.map((m) => [m.topicId, m.role]))),
  };
}

/** Wirksame Rolle für Inhalte direkt am Projekt (NONE, wenn es das Projekt nicht gibt). */
export async function getProjectRole(actor: Actor, projectId: string): Promise<MemberRole> {
  const loaded = await loadProjectContext(actor, projectId);
  return loaded ? effectiveProjectRole(actor, loaded.ctx) : "NONE";
}

/** Wirksame Rolle an einem Topic (NONE, wenn es das Topic nicht gibt). */
export async function getTopicRole(actor: Actor, topicId: string): Promise<MemberRole> {
  const topic = await prisma.topic.findUnique({ where: { id: topicId }, select: { projectId: true } });
  if (!topic) return "NONE";
  const loaded = await loadProjectContext(actor, topic.projectId);
  return loaded ? effectiveTopicRole(actor, loaded.ctx, topicId) : "NONE";
}

export type ProjectView = {
  project: Project;
  /** Topics, die der Akteur sehen darf. */
  topics: Topic[];
  /** Rolle für Inhalte direkt am Projekt (kann NONE sein: nur Topic-Rechte). */
  role: MemberRole;
  /** Rolle je sichtbarem Topic. */
  topicRoles: Map<string, MemberRole>;
  /**
   * Verwaltungsrecht (Einstellungsseiten sichtbar). In einem archivierten
   * Projekt nur noch zum Ansehen, Wiederherstellen und Löschen — ändern
   * zeigt `canChange`.
   */
  canManage: boolean;
  /** Verwalten UND ändern (Regel 7: nicht in archivierten Projekten). */
  canChange: boolean;
  /** Archiviert (Regel 7): Inhalte für alle nur lesbar. */
  archived: boolean;
  /** Darf archivieren bzw. wiederherstellen (`canArchiveProject`). */
  canArchive: boolean;
  /** Archivierte unter den sichtbaren Topics (Regel 7a) — für Listen, die sie hinten bzw. unter „Archiv“ zeigen. */
  archivedTopicIds: ReadonlySet<string>;
  ctx: ProjectAccessContext;
};

function toView(actor: Actor, project: ProjectWithTopics, ctx: ProjectAccessContext): ProjectView {
  const visible = new Set(visibleTopicIds(actor, ctx));
  const { topics, ...rest } = project;
  const shown = topics.filter((t) => visible.has(t.id));
  const canManage = canManageProject(actor, ctx);
  return {
    project: rest,
    topics: shown,
    role: effectiveProjectRole(actor, ctx),
    topicRoles: new Map(shown.map((t) => [t.id, effectiveTopicRole(actor, ctx, t.id)])),
    canManage,
    canChange: canManage && archiveAllows(ctx, "change"),
    archived: ctx.archived,
    canArchive: canArchiveProject(actor, ctx),
    archivedTopicIds: new Set(shown.filter((t) => t.archivedAt !== null).map((t) => t.id)),
    ctx,
  };
}

/**
 * Projekt samt sichtbaren Topics — oder NotFoundError, wenn es fehlt ODER
 * der Akteur es nicht sehen darf (keine Auskunft über Existenz).
 */
export async function requireProjectView(actor: Actor, projectId: string): Promise<ProjectView> {
  const loaded = await loadProjectContext(actor, projectId);
  if (!loaded || !canSeeProject(actor, loaded.ctx)) throw new NotFoundError("Projekt nicht gefunden.");
  return toView(actor, loaded.project, loaded.ctx);
}

/** Wie requireProjectView, aber über den Slug (für Seiten). */
export async function requireProjectViewBySlug(actor: Actor, slug: string): Promise<ProjectView> {
  const p = await prisma.project.findUnique({ where: { slug }, select: { id: true } });
  if (!p) throw new NotFoundError("Projekt nicht gefunden.");
  return requireProjectView(actor, p.id);
}

/** Merkt sich die Sichten je Akteur-Objekt für eine Darstellung (siehe listVisibleProjects). */
const visibleProjectsOfRender = cache((actor: Actor) => loadVisibleProjects(actor));

/**
 * Alle Projekte, die der Akteur sehen darf, nach Name sortiert.
 *
 * Eine Seite fragt das je Aufruf oft zehnmal ab (Layout, Zähler, Seite,
 * `readableWhere` in jedem Dienst). Deshalb gilt das Ergebnis für die Dauer
 * EINER Seitendarstellung (React Server Components) je Akteur-Objekt — die
 * Sitzung liefert dort über `getSessionState` (ebenfalls `cache`) für alle
 * Aufrufer dasselbe Objekt. Außerhalb einer Darstellung — Server Actions,
 * Route-Handler, MCP, Git, WebSocket, Worker, Tests — merkt sich React
 * nichts (Next führt Actions vor der Darstellung und außerhalb des
 * React-Anfragekontexts aus): Dort wird jedes Mal frisch geladen, eine
 * Entscheidung nach einer Rechteänderung in derselben Action sieht also den
 * neuen Stand. Die Darstellung nach einer Action ist ein neuer Kontext.
 * Abgesichert in tests/db/access-request-memo.db.test.ts.
 *
 * Die Liste ist eine Kopie; die Sichten selbst teilen sich alle Aufrufer
 * derselben Darstellung und dürfen nicht verändert werden.
 */
export async function listVisibleProjects(actor: Actor): Promise<ProjectView[]> {
  return [...(await visibleProjectsOfRender(actor))];
}

async function loadVisibleProjects(actor: Actor): Promise<ProjectView[]> {
  // Repo-Token (Regel 9): sieht keine Orte — die Regeln ergäben ohnehin NONE,
  // so wird gar nicht erst geladen.
  if (actor.kind === "repoToken") return [];
  // Vorauswahl in SQL, Entscheidung in den Regeln. Admins sehen alle nicht
  // privaten Projekte; private nur wie jeder andere über Eigentum/Mitgliedschaft.
  const related: Prisma.ProjectWhereInput[] = [
    { ownerId: actor.userId },
    { members: { some: { userId: actor.userId } } },
    { topics: { some: { members: { some: { userId: actor.userId } } } } },
  ];
  if (actor.userRole === "ADMIN") related.push({ isPrivate: false });
  let where: Prisma.ProjectWhereInput = { OR: related };
  if (actor.kind === "apiKey") {
    const projectIds = actor.scopes.flatMap((s) => (s.projectId ? [s.projectId] : []));
    const topicIds = actor.scopes.flatMap((s) => (s.topicId ? [s.topicId] : []));
    where = { AND: [where, { OR: [{ id: { in: projectIds } }, { topics: { some: { id: { in: topicIds } } } }] }] };
  }
  const projects = await prisma.project.findMany({
    where,
    orderBy: { name: "asc" },
    include: {
      topics: { orderBy: { name: "asc" } },
      members: { where: { userId: actor.userId }, select: { role: true } },
    },
  });
  if (projects.length === 0) return [];
  const topicMembers = await prisma.topicMember.findMany({
    where: { userId: actor.userId, topic: { projectId: { in: projects.map((p) => p.id) } } },
    select: { topicId: true, role: true },
  });
  const topicRoles = new Map(topicMembers.map((m) => [m.topicId, m.role]));
  const out: ProjectView[] = [];
  for (const p of projects) {
    const { members, ...project } = p;
    const ctx = buildContext(p, members[0]?.role ?? null, topicRolesIn(p.topics, topicRoles));
    if (canSeeProject(actor, ctx)) out.push(toView(actor, project, ctx));
  }
  return out;
}

/** Topic samt Projekt-Sicht; NotFoundError, wenn unsichtbar. */
export async function requireTopicView(
  actor: Actor,
  projectId: string,
  topicSlug: string,
): Promise<{
  view: ProjectView;
  topic: Topic;
  role: MemberRole;
  canManage: boolean;
  canChange: boolean;
  /** Das Topic selbst ist archiviert (Regel 7a; das Projekt-Archiv steht in `view.archived`). */
  topicArchived: boolean;
  /** Darf das Topic archivieren bzw. wiederherstellen (`canArchiveTopic`). */
  canArchive: boolean;
}> {
  const view = await requireProjectView(actor, projectId);
  const topic = view.topics.find((t) => t.slug === topicSlug);
  if (!topic) throw new NotFoundError("Topic nicht gefunden.");
  const canManage = canManageTopic(actor, view.ctx, topic.id);
  return {
    view,
    topic,
    role: view.topicRoles.get(topic.id) ?? "NONE",
    canManage,
    canChange: canManage && archiveAllows(view.ctx, "change", topic.id),
    topicArchived: topic.archivedAt !== null,
    canArchive: canArchiveTopic(actor, view.ctx, topic.id),
  };
}

/** Passender Archiv-Fehler für einen archivierten Ort: Projekt vor Topic (das Projekt-Archiv hat Vorrang). */
function archivedPlaceError(ctx: ProjectAccessContext): ArchivedProjectError {
  return ctx.archived ? new ArchivedProjectError() : new ArchivedTopicError();
}

export type ContentTarget = { projectId: string; topicId?: string | null };

/**
 * Prüft das Recht an einem Inhalt (Notiz, Datei, Grafik, Repo, Suche) mit
 * optionalem Topic. Unsichtbar → NotFoundError, sichtbar aber zu wenig Recht
 * → AccessDeniedError. Liefert die wirksame Rolle.
 *
 * Archiviertes Projekt (Regel 7): Wer mehr als Lesen verlangt — oder mit
 * `changes` etwas am Ort ändert, wofür sonst Leserecht genügt (Termin in den
 * eigenen Kalender eintragen merkt das an der Notiz) —, bekommt
 * ArchivedProjectError mit eindeutiger Meldung. Nur wer den Ort sieht,
 * erfährt so, dass er archiviert ist.
 */
export async function requireContentRole(actor: Actor, target: ContentTarget, min: MemberRole, opts: { changes?: boolean } = {}): Promise<MemberRole> {
  const { ctx, role } = await loadReadable(actor, target);
  if (placeArchived(ctx, target.topicId) && (opts.changes || roleRank(min) > roleRank("VIEWER"))) throw archivedPlaceError(ctx);
  if (!atLeast(role, min)) throw new AccessDeniedError();
  return role;
}

/** Ein einzeln archivierbarer Eintrag (Notiz, Link): Ort und eigenes Archiv — `archivedAt` ist Pflicht, damit kein Aufrufer es vergisst. */
export type EntryTarget = ContentTarget & { archivedAt: Date | null };

/**
 * Wie `requireContentRole`, dazu Regel 7b: Ist der Eintrag selbst
 * archiviert, wirft jede Anforderung über VIEWER (bzw. mit `changes`)
 * ArchivedEntryError. Reihenfolge: zuerst der Ort (unsichtbar → 404,
 * archivierter Ort → dessen Fehler, zu wenig Recht → 403), dann der Eintrag.
 */
export async function requireEntryRole(actor: Actor, entry: EntryTarget, min: MemberRole, opts: { changes?: boolean } = {}): Promise<MemberRole> {
  const role = await requireContentRole(actor, entry, min, opts);
  if (entryArchiveBlocks({ archived: entry.archivedAt !== null }, min, opts)) throw new ArchivedEntryError();
  return role;
}

/**
 * Notiz bzw. Link archivieren oder wiederherstellen (Regel 7b,
 * `canArchiveEntry`). Unsichtbar → 404; archivierter Ort → dessen Fehler
 * (Vorrang des übergeordneten Archivs); zu wenig Recht → 403.
 */
export async function requireEntryArchiver(actor: Actor, entry: ContentTarget): Promise<MemberRole> {
  const { ctx, role } = await loadReadable(actor, entry);
  if (canArchiveEntry(actor, ctx, entry.topicId)) return role;
  if (placeArchived(ctx, entry.topicId)) throw archivedPlaceError(ctx);
  throw new AccessDeniedError("Archivieren darf, wer hier bearbeiten darf.");
}

/**
 * Topic archivieren bzw. wiederherstellen (Regel 7a, `canArchiveTopic`).
 * Unsichtbar → 404; archiviertes Projekt → ArchivedProjectError; sonst ohne
 * Verwaltungsrecht 403.
 */
export async function requireTopicArchiver(actor: Actor, topicId: string): Promise<{ view: ProjectView; topic: Topic }> {
  const t = await prisma.topic.findUnique({ where: { id: topicId }, select: { projectId: true } });
  if (!t) throw new NotFoundError("Topic nicht gefunden.");
  const view = await requireProjectView(actor, t.projectId);
  const topic = view.topics.find((x) => x.id === topicId);
  if (!topic) throw new NotFoundError("Topic nicht gefunden.");
  if (canArchiveTopic(actor, view.ctx, topicId)) return { view, topic };
  if (view.ctx.archived) throw new ArchivedProjectError();
  throw new AccessDeniedError(actor.kind === "session" ? "Archivieren dürfen nur die Verwalter des Topics." : "Topics lassen sich nur in der Web-Oberfläche archivieren.");
}

/** Prisma-Bedingung für Inhalte an bestimmten Orten EINES Projekts. */
export type PlacesWhere = { projectId: string; OR: Array<{ topicId: null } | { topicId: { in: string[] } }> };

/**
 * Lesefilter für mehrere Orte eines Projekts (`null` = direkt am Projekt) —
 * für Listen über Projekt und Topics in EINER Abfrage (MCP `list_*`). Prüft
 * jeden Ort genau wie `requireContentRole(…, "VIEWER")` (Projekt oder Topic
 * unbekannt bzw. nicht lesbar → NotFoundError), lädt den Kontext aber nur
 * einmal statt je Ort.
 */
export async function readableWhereAtPlaces(actor: Actor, projectId: string, topicIds: ReadonlyArray<string | null>): Promise<PlacesWhere> {
  const loaded = await loadProjectContext(actor, projectId);
  if (!loaded) throw new NotFoundError();
  for (const topicId of topicIds) readableRole(actor, loaded.ctx, topicId);
  const topics = topicIds.filter((t): t is string => t !== null);
  const OR: PlacesWhere["OR"] = [];
  if (topicIds.includes(null)) OR.push({ topicId: null });
  if (topics.length) OR.push({ topicId: { in: topics } });
  return { projectId, OR };
}

/**
 * Ziel eines Verschiebens in ein ANDERES Projekt: verlangt dort dasselbe
 * Recht wie Anlegen (EDITOR, beim API-Key also WRITE-Scope). Jeder
 * Fehlschlag — unbekannt, unsichtbar, nur lesbar, Topic gehört nicht zum
 * Projekt — meldet einheitlich „nicht gefunden“: Ziele ohne Schreibrecht
 * sind nicht wählbar, und eine Id soll nicht verraten, ob es den Ort gibt.
 */
export async function requireMoveTarget(actor: Actor, target: { projectId: string; topicId: string | null }): Promise<MemberRole> {
  try {
    return await requireContentRole(actor, target, "EDITOR");
  } catch (err) {
    // Archiviertes, aber sichtbares Ziel: eindeutige Meldung statt „nicht gefunden“ (verrät nichts Unsichtbares).
    if (err instanceof ArchivedProjectError) throw err;
    if (err instanceof NotFoundError || err instanceof AccessDeniedError) throw new NotFoundError("Ziel nicht gefunden.");
    throw err;
  }
}

/** Ein Ort, an dem der Akteur schreiben darf (Projekt direkt bzw. Topic). */
export type WritablePlace = { topicId: string | null; topicName: string | null; topicSlug: string | null };

export type WritableProject = {
  id: string;
  name: string;
  slug: string;
  isPrivate: boolean;
  places: WritablePlace[];
};

/**
 * Alle Orte mit mindestens EDITOR — Auswahl „Verschieben“ über
 * Projektgrenzen. Gleiche Regeln wie überall (private Projekte, Scopes eines
 * API-Keys); Projekte ohne beschreibbaren Ort fehlen ganz.
 */
export async function listWritablePlaces(actor: Actor): Promise<WritableProject[]> {
  const out: WritableProject[] = [];
  for (const v of await listVisibleProjects(actor)) {
    const places: WritablePlace[] = [];
    if (atLeast(v.role, "EDITOR")) places.push({ topicId: null, topicName: null, topicSlug: null });
    for (const t of v.topics) {
      if (atLeast(v.topicRoles.get(t.id) ?? "NONE", "EDITOR")) places.push({ topicId: t.id, topicName: t.name, topicSlug: t.slug });
    }
    if (places.length > 0) out.push({ id: v.project.id, name: v.project.name, slug: v.project.slug, isPrivate: v.project.isPrivate, places });
  }
  return out;
}

/**
 * Projektverwaltung (Mitglieder, Einstellungen, Löschen, Topics löschen).
 * `action` sagt, was geschehen soll (Regel 7): Standard `change` ist in
 * einem archivierten Projekt gesperrt; `view` (Mitglieder ansehen) und
 * `lifecycle` (Löschen) bleiben erlaubt.
 */
export async function requireProjectManager(actor: Actor, projectId: string, action: ManageAction = "change"): Promise<ProjectView> {
  const view = await requireProjectView(actor, projectId);
  if (!view.canManage) throw new AccessDeniedError();
  if (!archiveAllows(view.ctx, action)) throw new ArchivedProjectError();
  return view;
}

/**
 * Commit in ein Repo über die App (Regel 5b, canCommitToRepo). Unsichtbar →
 * NotFoundError; archiviert → ArchivedProjectError; Spiegel, fehlender
 * Schalter am Key oder zu wenig Recht → AccessDeniedError mit Grund (der Ort
 * ist dann ohnehin sichtbar).
 */
export async function requireRepoCommitter(
  actor: Actor,
  repo: { projectId: string; topicId: string | null; kind: RepoKindForAccess },
): Promise<MemberRole> {
  const { ctx, role } = await loadReadable(actor, repo);
  if (canCommitToRepo(actor, ctx, repo)) return role;
  if (placeArchived(ctx, repo.topicId)) throw archivedPlaceError(ctx);
  if (repo.kind !== "HOSTED") throw new AccessDeniedError("Dieses Repo ist ein Spiegel und schreibgeschützt.");
  if (actor.kind === "apiKey" && actor.repoWrite !== true) {
    throw new AccessDeniedError("Dieser API-Key darf nicht in Repos schreiben (Schalter „Darf in Repos schreiben“ ist aus).");
  }
  throw new AccessDeniedError("Kein Schreibrecht an diesem Repo.");
}

/** Topic anlegen: Web-Sitzung als Projekt-Manager oder Key nach der engen Ausnahme (rules.ts, canCreateTopic). */
export async function requireTopicCreator(actor: Actor, projectId: string): Promise<ProjectView> {
  const view = await requireProjectView(actor, projectId);
  if (!canCreateTopic(actor, view.ctx)) throw view.ctx.archived ? new ArchivedProjectError() : new AccessDeniedError();
  return view;
}

/** Topic-Verwaltung (Umbenennen, Mitglieder); `action` wie bei requireProjectManager. */
export async function requireTopicManager(actor: Actor, topicId: string, action: ManageAction = "change"): Promise<{ view: ProjectView; topic: Topic }> {
  const t = await prisma.topic.findUnique({ where: { id: topicId }, select: { projectId: true } });
  if (!t) throw new NotFoundError("Topic nicht gefunden.");
  const view = await requireProjectView(actor, t.projectId);
  const topic = view.topics.find((x) => x.id === topicId);
  if (!topic) throw new NotFoundError("Topic nicht gefunden.");
  if (!canManageTopic(actor, view.ctx, topicId)) throw new AccessDeniedError();
  if (!archiveAllows(view.ctx, action, topicId)) throw archivedPlaceError(view.ctx);
  return { view, topic };
}

/**
 * Archivieren bzw. Wiederherstellen (Regel 7, `canArchiveProject`):
 * Verwaltende über Web, in privaten Projekten nur der Eigentümer.
 * Unsichtbar → 404, sichtbar ohne Recht → 403.
 */
export async function requireProjectArchiver(actor: Actor, projectId: string): Promise<ProjectView> {
  const view = await requireProjectView(actor, projectId);
  if (!view.canArchive) {
    throw new AccessDeniedError(
      view.project.isPrivate ? "Ein privates Projekt archiviert nur der Eigentümer." : "Archivieren dürfen nur die Verwalter des Projekts.",
    );
  }
  return view;
}

/**
 * Lesefilter für Inhalte und Suche: Prisma-Bedingung für Modelle mit
 * `projectId` und optionalem `topicId` (Note, FileEntry, Diagram, Repo,
 * Chunk). Enthält genau die Zeilen, die der Akteur lesen darf — Chunks ohne
 * Leserecht erscheinen so nie. Für Raw-SQL liefert `readableScope` dieselbe
 * Information als Listen.
 */
export async function readableScope(
  actor: Actor,
  opts: { projectId?: string } = {},
): Promise<{ projectIds: string[]; hiddenTopicIds: string[]; topicIds: string[] }> {
  let views = await listVisibleProjects(actor);
  if (opts.projectId) views = views.filter((v) => v.project.id === opts.projectId);
  return scopeOfViews(views);
}

/**
 * Wie `readableScope`, aber aus bereits geladenen Sichten (`listVisibleProjects`)
 * — für Aufrufer, die die Sichten ohnehin brauchen (Seitenleiste), damit die
 * Rechte nicht zweimal geladen werden.
 */
export function scopeOfViews(views: ProjectView[]): { projectIds: string[]; hiddenTopicIds: string[]; topicIds: string[] } {
  const projectIds: string[] = [];
  const hiddenTopicIds: string[] = [];
  const topicIds: string[] = [];
  for (const v of views) {
    const visible = new Set(v.topics.map((t) => t.id));
    if (atLeast(v.role, "VIEWER")) {
      projectIds.push(v.project.id);
      for (const id of v.ctx.topicIds) if (!visible.has(id)) hiddenTopicIds.push(id);
    } else {
      topicIds.push(...visible);
    }
  }
  return { projectIds, hiddenTopicIds, topicIds };
}

/**
 * Bedeutung: (Projekt lesbar UND (kein Topic ODER Topic nicht verborgen))
 * ODER (Topic einzeln lesbar).
 */
export async function readableWhere(
  actor: Actor,
  opts: { projectId?: string } = {},
): Promise<{ OR: Array<Record<string, unknown>> }> {
  return readableWhereOfScope(await readableScope(actor, opts));
}

/**
 * Wie `readableWhere`, aber aus bereits geladenen Sichten
 * (`listVisibleProjects`) — für Aufrufer, die die Sichten ohnehin brauchen
 * (Notizen-Baum), damit die Rechte nicht zweimal geladen werden.
 */
export function readableWhereOfViews(views: ProjectView[]): { OR: Array<Record<string, unknown>> } {
  return readableWhereOfScope(scopeOfViews(views));
}

function readableWhereOfScope(s: { projectIds: string[]; hiddenTopicIds: string[]; topicIds: string[] }): { OR: Array<Record<string, unknown>> } {
  return {
    OR: [
      {
        projectId: { in: s.projectIds },
        OR: [{ topicId: null }, { topicId: { notIn: s.hiddenTopicIds } }],
      },
      { topicId: { in: s.topicIds } },
    ],
  };
}

export type PlaceMember = { id: string; name: string | null; email: string };

/**
 * Mitglieder eines Ortes (Projekt direkt oder Topic), die dort mindestens
 * lesen dürfen — für die Zuordnung von `@Name` in Aufgaben. Gezählt werden
 * nur ausdrückliche Beziehungen (Eigentümer, Projekt- und Topic-Mitglieder);
 * Admins ohne Mitgliedschaft gehören nicht dazu, gesperrte Nutzer nie.
 */
export async function listPlaceMembers(target: ContentTarget, db: Db = prisma): Promise<PlaceMember[]> {
  const userSelect = { id: true, name: true, email: true, status: true } as const;
  const project = await db.project.findUnique({
    where: { id: target.projectId },
    select: { ownerId: true, isPrivate: true, archivedAt: true, owner: { select: userSelect }, members: { select: { role: true, user: { select: userSelect } } }, topics: { select: { id: true, archivedAt: true } } },
  });
  if (!project) return [];
  const topicId = target.topicId ?? null;
  const topicMembers = topicId ? await db.topicMember.findMany({ where: { topicId }, select: { role: true, user: { select: userSelect } } }) : [];
  const users = new Map<string, { id: string; name: string | null; email: string; status: string }>();
  for (const u of [project.owner, ...project.members.map((m) => m.user), ...topicMembers.map((m) => m.user)]) users.set(u.id, u);
  const out: PlaceMember[] = [];
  for (const u of users.values()) {
    if (u.status === "BLOCKED") continue;
    const ctx = buildContext(
      { ...project, id: target.projectId },
      project.members.find((m) => m.user.id === u.id)?.role ?? null,
      new Map(topicMembers.filter((m) => m.user.id === u.id).map((m) => [topicId!, m.role])),
    );
    // Als gewöhnlicher Nutzer bewerten: Admin-Rechte allein machen niemanden zum Mitglied.
    const who = { userId: u.id, userRole: "USER" as const };
    const role = topicId ? userTopicRole(who, ctx, topicId) : userProjectRole(who, ctx);
    if (atLeast(role, "VIEWER")) out.push({ id: u.id, name: u.name, email: u.email });
  }
  return out.sort((a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email));
}

/** Woher eine wirksame Rolle kommt (für die Anzeige in der Benutzerverwaltung). */
export type RoleSource = "admin" | "owner" | "project" | "topic" | "none";

export type SubjectTopicAccess = {
  topic: Topic;
  /** Eingetragene Topic-Rolle; null = keine, es gilt die Projekt-Rolle. */
  topicRole: MemberRole | null;
  /** Wirksame Rolle des Nutzers am Topic (Regeln 1 und 2). */
  effective: MemberRole;
  source: RoleSource;
};

export type SubjectProjectAccess = {
  project: Project;
  /** Eingetragene Projekt-Rolle; null = kein Projektmitglied. */
  projectRole: MemberRole | null;
  /** Wirksame Rolle für Inhalte direkt am Projekt. */
  effective: MemberRole;
  source: RoleSource;
  isOwner: boolean;
  /** Sieht der Nutzer das Projekt (auch nur über Topic-Rollen, Regel 4)? */
  visible: boolean;
  topics: SubjectTopicAccess[];
};

export type UserAccessOverview = {
  /** Projekte, die der handelnde Admin verwalten darf, mit den Rechten des Nutzers. */
  projects: SubjectProjectAccess[];
  /**
   * Private Projekte, die der handelnde Admin NICHT verwalten darf und in
   * denen der Nutzer Eigentümer ist oder etwas sieht — nur als Zahl, ohne
   * Namen, Topics und Rollen.
   */
  hiddenPrivateCount: number;
};

/**
 * Rechte EINES Nutzers in allen Projekten der Instanz — für die
 * Benutzerverwaltung. Bewertet mit denselben Regeln wie jede Anfrage
 * (`userProjectRole`, `userTopicRole`, `canSeeProject`), als Web-Sitzung des
 * Nutzers, also ohne Key-Beschränkung. Wer das sehen darf (nur Admins),
 * prüft der aufrufende Dienst.
 *
 * Gefiltert nach dem HANDELNDEN (`viewer`): Ein privates Projekt erscheint
 * nur, wenn der Handelnde es selbst verwalten darf (sonst verrieten Namen
 * von Projekt und Topics und die Mitgliederstruktur etwas, und zuweisen
 * könnte er dort ohnehin nichts); darin nur die Topics, die er selbst sieht.
 * Sonst zählt es nur mit, falls der Nutzer dort Zugang hat.
 */
export async function describeUserAccess(
  viewer: Actor,
  subject: { userId: string; userRole: Actor["userRole"] },
): Promise<UserAccessOverview> {
  const userIds = [...new Set([subject.userId, viewer.userId])];
  const [projects, topicMembers] = await Promise.all([
    prisma.project.findMany({
      orderBy: { name: "asc" },
      include: {
        topics: { orderBy: { name: "asc" } },
        members: { where: { userId: { in: userIds } }, select: { userId: true, role: true } },
      },
    }),
    prisma.topicMember.findMany({ where: { userId: { in: userIds } }, select: { userId: true, topicId: true, role: true } }),
  ]);
  const rolesOf = (userId: string) => new Map(topicMembers.filter((m) => m.userId === userId).map((m) => [m.topicId, m.role]));
  const subjectTopicRoles = rolesOf(subject.userId);
  const viewerTopicRoles = rolesOf(viewer.userId);
  const who: Actor = { kind: "session", userId: subject.userId, userRole: subject.userRole };
  const out: SubjectProjectAccess[] = [];
  let hiddenPrivateCount = 0;
  for (const p of projects) {
    const { members, topics, ...project } = p;
    const contextFor = (userId: string, roles: Map<string, MemberRole>): ProjectAccessContext =>
      buildContext(p, members.find((m) => m.userId === userId)?.role ?? null, topicRolesIn(topics, roles));
    const ctx = contextFor(subject.userId, subjectTopicRoles);
    const visible = canSeeProject(who, ctx);
    const isOwner = p.ownerId === subject.userId;
    let shownTopics = topics;
    if (p.isPrivate) {
      const viewerCtx = contextFor(viewer.userId, viewerTopicRoles);
      if (!canManageProject(viewer, viewerCtx)) {
        if (visible || isOwner) hiddenPrivateCount++;
        continue;
      }
      const viewerTopics = new Set(visibleTopicIds(viewer, viewerCtx));
      shownTopics = topics.filter((t) => viewerTopics.has(t.id));
    }
    // Herkunft „Admin“ nur, wo die Admin-Rolle wirklich zählt (nicht in privaten Projekten).
    const superior: RoleSource | null = isOwner ? "owner" : subject.userRole === "ADMIN" && !p.isPrivate ? "admin" : null;
    out.push({
      project,
      projectRole: ctx.projectRole,
      effective: userProjectRole(who, ctx),
      source: superior ?? (ctx.projectRole ? "project" : "none"),
      isOwner,
      visible,
      topics: shownTopics.map((topic) => {
        const topicRole = ctx.topicRoles.get(topic.id) ?? null;
        const eff = userTopicRole(who, ctx, topic.id);
        const source: RoleSource = superior ?? (topicRole ? "topic" : ctx.projectRole ? "project" : "none");
        return { topic, topicRole, effective: eff, source };
      }),
    });
  }
  return { projects: out, hiddenPrivateCount };
}

// ---------------------------------------------------------------------------
// Private Projekte
// ---------------------------------------------------------------------------

/**
 * Privat-Schalter eines Projekts: nur der Eigentümer über Web
 * (`canSetProjectPrivacy`). Unsichtbar → 404, sichtbar ohne Recht → 403.
 */
export async function requireProjectPrivacyOwner(actor: Actor, projectId: string): Promise<ProjectView> {
  const view = await requireProjectView(actor, projectId);
  if (view.archived && actor.kind === "session" && actor.userId === view.project.ownerId) throw new ArchivedProjectError();
  if (!canSetProjectPrivacy(actor, view.ctx)) throw new AccessDeniedError("Nur der Eigentümer kann ein Projekt privat schalten.");
  return view;
}

/** Was ein Admin von einem privaten Projekt erfährt — bewusst nicht mehr. */
export type HiddenPrivateProject = {
  id: string;
  name: string;
  owner: { name: string | null; email: string };
  createdAt: Date;
};

/**
 * Private Projekte, die der Admin NICHT ohnehin sehen darf (kein Eigentum,
 * keine Mitgliedschaft mit Leserecht) — nur Id, Name, Eigentümer und
 * Anlagedatum. Keine Beschreibung, kein Kurzname (keine Adresse), keine
 * Topics, keine Zähler, keine Mitglieder.
 */
export async function listHiddenPrivateProjects(actor: Actor): Promise<HiddenPrivateProject[]> {
  if (!canOverseePrivateProjects(actor)) throw new AccessDeniedError();
  const [rows, topicMembers] = await Promise.all([
    prisma.project.findMany({
      where: { isPrivate: true },
      orderBy: [{ name: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        name: true,
        ownerId: true,
        isPrivate: true,
        archivedAt: true,
        createdAt: true,
        owner: { select: { name: true, email: true } },
        topics: { select: { id: true, archivedAt: true } },
        members: { where: { userId: actor.userId }, select: { role: true } },
      },
    }),
    prisma.topicMember.findMany({ where: { userId: actor.userId, topic: { project: { isPrivate: true } } }, select: { topicId: true, role: true } }),
  ]);
  const topicRoles = new Map(topicMembers.map((m) => [m.topicId, m.role]));
  const out: HiddenPrivateProject[] = [];
  for (const r of rows) {
    const ctx = buildContext(r, r.members[0]?.role ?? null, topicRolesIn(r.topics, topicRoles));
    if (canSeeProject(actor, ctx)) continue;
    out.push({ id: r.id, name: r.name, owner: { name: r.owner.name, email: r.owner.email }, createdAt: r.createdAt });
  }
  return out;
}

/**
 * Löschen eines privaten Projekts durch einen Admin ohne Einblick
 * (`canDeletePrivateProjectAsAdmin`). Nicht private oder unbekannte Projekte:
 * NotFoundError — die gewöhnliche Löschung läuft über requireProjectManager.
 * Liefert nur, was die Bestätigung braucht.
 */
export async function requirePrivateProjectAdminDelete(actor: Actor, projectId: string): Promise<{ id: string; name: string; ownerId: string }> {
  if (!canOverseePrivateProjects(actor)) throw new AccessDeniedError();
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, ownerId: true, isPrivate: true } });
  if (!p || !canDeletePrivateProjectAsAdmin(actor, p)) throw new NotFoundError("Privates Projekt nicht gefunden.");
  return { id: p.id, name: p.name, ownerId: p.ownerId };
}

/** Export als ZIP: nur Web-Sitzung (Regel canExportContent), sonst AccessDeniedError. */
export function requireExportAccess(actor: Actor): void {
  if (!canExportContent(actor)) throw new AccessDeniedError("Exportieren geht nur in der Web-Oberfläche, nicht mit einem API-Key.");
}

// ---------------------------------------------------------------------------
// Sicherung nach GitHub (lib/github-backup)
// ---------------------------------------------------------------------------

export type GithubBackupAccess = {
  /** Wirksame Rolle am Ort (mindestens VIEWER, sonst gäbe es NotFoundError). */
  role: MemberRole;
  canConfigure: boolean;
  canRun: boolean;
  /** Ort archiviert (Regel 7/7a: Projekt oder Topic): Sicherung ruht, nichts einrichten oder auslösen. */
  archived: boolean;
  /** Passender Fehler, falls `archived` (Projekt vor Topic). */
  archivedError?: ArchivedProjectError;
};

/**
 * Stand der Sicherung ansehen: Leserecht am Ort (unsichtbar → 404). Liefert
 * dazu, ob der Akteur einrichten bzw. auslösen darf (Regeln
 * canConfigureGithubBackup, canRunGithubBackup).
 */
export async function requireGithubBackupView(actor: Actor, target: ContentTarget): Promise<GithubBackupAccess> {
  const { ctx, role } = await loadReadable(actor, target);
  return {
    role,
    canConfigure: canConfigureGithubBackup(actor, ctx, target.topicId),
    canRun: canRunGithubBackup(actor, ctx, target.topicId),
    archived: placeArchived(ctx, target.topicId),
    archivedError: placeArchived(ctx, target.topicId) ? archivedPlaceError(ctx) : undefined,
  };
}

/** Ziel einrichten/ändern/entfernen; sonst 404 (unsichtbar) bzw. 403. */
export async function requireGithubBackupConfig(actor: Actor, target: ContentTarget): Promise<void> {
  const access = await requireGithubBackupView(actor, target);
  if (access.archivedError) throw access.archivedError;
  if (!access.canConfigure) {
    throw new AccessDeniedError(
      actor.kind === "apiKey"
        ? "Das Sicherungsziel lässt sich nur in der Web-Oberfläche einrichten."
        : "Das Sicherungsziel richten nur Verwalter dieses Ortes ein — in privaten Projekten nur der Eigentümer.",
    );
  }
}

/** Sicherung auslösen: ab EDITOR (API-Key: WRITE-Scope); sonst 404 bzw. 403. */
export async function requireGithubBackupRun(actor: Actor, target: ContentTarget): Promise<void> {
  const access = await requireGithubBackupView(actor, target);
  if (access.archivedError) throw access.archivedError;
  if (!access.canRun) throw new AccessDeniedError("Sichern braucht Schreibrecht an diesem Ort.");
}

/**
 * Für den Lauf im Worker: Akteur der Person, die das Ziel eingerichtet hat —
 * als Web-Sitzung bewertet (ohne Key-Grenzen), mit ihren Rechten zum
 * Zeitpunkt des Laufs. Fehlt sie, ist sie gesperrt oder hat sie das
 * Verwaltungsrecht am Ort verloren: AccessDeniedError mit verständlicher
 * Meldung — dann wird nichts gesichert. Der Umfang des Laufs folgt danach
 * ihrem Leserecht (readableWhere im Export-Plan).
 */
export async function githubBackupRunActor(configuredById: string | null, target: ContentTarget): Promise<Actor> {
  const lost = "Die Person, die das Ziel eingerichtet hat, darf es nicht mehr verwalten — bitte das Ziel neu einrichten lassen.";
  if (!configuredById) throw new AccessDeniedError(lost);
  const user = await prisma.user.findUnique({ where: { id: configuredById }, select: { id: true, role: true, status: true } });
  if (!user || user.status === "BLOCKED") throw new AccessDeniedError(lost);
  const actor: Actor = { kind: "session", userId: user.id, userRole: user.role };
  const loaded = await loadProjectContext(actor, target.projectId);
  if (!loaded || !canConfigureGithubBackup(actor, loaded.ctx, target.topicId)) throw new AccessDeniedError(lost);
  return actor;
}

/**
 * Akteur für Hintergrundarbeit im Auftrag einer Person (z. B. Notiz aus
 * einer Sprachnotiz, lib/capture/voice.ts): handelt mit genau ihren
 * Rechten wie eine Web-Sitzung. Gesperrt oder gelöscht → null, dann
 * geschieht nichts. Die Rechte am Ort prüft danach der jeweilige Dienst.
 */
export async function backgroundActorOf(userId: string): Promise<Actor | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, status: true } });
  if (!user || user.status === "BLOCKED") return null;
  return { kind: "session", userId: user.id, userRole: user.role };
}

// ---------------------------------------------------------------------------
// Push-Ziel eigener Repos (lib/git/push-mirror)
// ---------------------------------------------------------------------------

export type PushTargetRepoRef = { projectId: string; topicId: string | null; kind: RepoKindForAccess };

export type PushTargetAccess = {
  /** Wirksame Rolle am Ort (mindestens VIEWER, sonst NotFoundError). */
  role: MemberRole;
  canConfigure: boolean;
  canRun: boolean;
  canPull: boolean;
  /** Ort des Repos archiviert (Projekt oder Topic). */
  archived: boolean;
  archivedError?: ArchivedProjectError;
};

/** Stand des Push-Ziels ansehen: Leserecht am Ort des Repos (unsichtbar → 404) — dazu, was der Akteur darf. */
export async function requirePushTargetView(actor: Actor, repo: PushTargetRepoRef): Promise<PushTargetAccess> {
  const { ctx, role } = await loadReadable(actor, repo);
  return {
    role,
    canConfigure: canConfigurePushTarget(actor, ctx, repo),
    canRun: canRunPushTarget(actor, ctx, repo),
    canPull: canPullFromPushTarget(actor, ctx, repo),
    archived: placeArchived(ctx, repo.topicId),
    archivedError: placeArchived(ctx, repo.topicId) ? archivedPlaceError(ctx) : undefined,
  };
}

/** Einrichten, ändern, entfernen, erzwingen (canConfigurePushTarget); sonst 404 bzw. 403 mit Grund. */
export async function requirePushTargetConfig(actor: Actor, repo: PushTargetRepoRef): Promise<void> {
  const access = await requirePushTargetView(actor, repo);
  if (access.archivedError) throw access.archivedError;
  if (access.canConfigure) return;
  if (repo.kind !== "HOSTED") throw new AccessDeniedError("Ein Push-Ziel gibt es nur für eigene Repos, nicht für Spiegel.");
  throw new AccessDeniedError(
    actor.kind === "apiKey"
      ? "Das Push-Ziel lässt sich nur in der Web-Oberfläche verwalten."
      : "Das Push-Ziel verwalten nur Verwalter dieses Ortes — in privaten Projekten nur der Eigentümer.",
  );
}

/** „Jetzt übertragen“ (canRunPushTarget); sonst 404 bzw. 403. */
export async function requirePushTargetRun(actor: Actor, repo: PushTargetRepoRef): Promise<void> {
  const access = await requirePushTargetView(actor, repo);
  if (access.archivedError) throw access.archivedError;
  if (!access.canRun) throw new AccessDeniedError("Übertragen braucht Schreibrecht an diesem Repo.");
}

/** „Stand vom Ziel holen“ (canPullFromPushTarget); sonst 404 bzw. 403. */
export async function requirePushTargetPull(actor: Actor, repo: PushTargetRepoRef): Promise<void> {
  const access = await requirePushTargetView(actor, repo);
  if (access.archivedError) throw access.archivedError;
  if (!access.canPull) {
    throw new AccessDeniedError(actor.kind === "apiKey" ? "Den Stand vom Ziel holt man nur in der Web-Oberfläche." : "Stand holen braucht Schreibrecht an diesem Repo.");
  }
}

/**
 * Für den Lauf im Worker: Die Person, die das Ziel eingerichtet hat, muss es
 * JETZT noch verwalten dürfen (als Web-Sitzung bewertet). Fehlt sie, ist sie
 * gesperrt oder hat sie das Recht verloren, wird nichts übertragen — wie bei
 * der Sicherung nach GitHub (githubBackupRunActor).
 */
export async function pushTargetRunActor(configuredById: string | null, repo: PushTargetRepoRef): Promise<Actor> {
  const lost = "Die Person, die das Push-Ziel eingerichtet hat, darf es nicht mehr verwalten — bitte das Ziel neu einrichten lassen.";
  if (!configuredById) throw new AccessDeniedError(lost);
  const user = await prisma.user.findUnique({ where: { id: configuredById }, select: { id: true, role: true, status: true } });
  if (!user || user.status === "BLOCKED") throw new AccessDeniedError(lost);
  const actor: Actor = { kind: "session", userId: user.id, userRole: user.role };
  const loaded = await loadProjectContext(actor, repo.projectId);
  // Archiv nicht hier: Den Lauf im Archiv überspringt der Worker selbst (lib/git/push-mirror.ts).
  if (!loaded || !canConfigurePushTarget(actor, { ...loaded.ctx, archived: false, archivedTopicIds: [] }, repo)) throw new AccessDeniedError(lost);
  return actor;
}

// ---------------------------------------------------------------------------
// Öffentliche Teilen-Links (Regel 8, lib/shares)
// ---------------------------------------------------------------------------

export type PublicShareAccess = {
  /** Wirksame Rolle am Ort (mindestens VIEWER, sonst NotFoundError). */
  role: MemberRole;
  /** Darf hier einen neuen öffentlichen Link anlegen (`canSharePublicly`). */
  canShare: boolean;
  /** Ort archiviert (Projekt oder Topic). */
  archived: boolean;
  archivedError?: ArchivedProjectError;
  isPrivate: boolean;
  ctx: ProjectAccessContext;
};

/**
 * Ort eines Inhalts für die Teilen-Funktion: Leserecht nötig (unsichtbar →
 * 404); liefert, ob der Akteur hier teilen darf. Der Instanz-Schalter kommt
 * vom Aufrufer (lib/shares/settings.ts — lib/access hängt von keinem
 * Fachbereich ab).
 */
export async function publicShareAccess(actor: Actor, target: ContentTarget, opts: { enabled: boolean }, db: Db = prisma): Promise<PublicShareAccess> {
  const { ctx, role } = await loadReadable(actor, target, db);
  return {
    role,
    canShare: canSharePublicly(actor, ctx, target.topicId, opts),
    archived: placeArchived(ctx, target.topicId),
    archivedError: placeArchived(ctx, target.topicId) ? archivedPlaceError(ctx) : undefined,
    isPrivate: ctx.isPrivate,
    ctx,
  };
}

/**
 * Anlegen eines öffentlichen Links; sonst 404 (unsichtbar), Archiv-Fehler
 * (Projekt, Topic oder — Regel 7b — der Eintrag selbst) bzw. 403 mit Grund.
 */
export async function requirePublicShareCreator(actor: Actor, target: EntryTarget, opts: { enabled: boolean }): Promise<PublicShareAccess> {
  if (actor.kind !== "session") throw new AccessDeniedError("Öffentliche Links lassen sich nur in der Web-Oberfläche anlegen, nicht mit einem API-Key.");
  // Ausgeschaltet: wie „gibt es nicht“ — die Funktion ist dann unsichtbar.
  if (!opts.enabled) throw new NotFoundError();
  const access = await publicShareAccess(actor, target, opts);
  if (access.archivedError) throw access.archivedError;
  if (target.archivedAt !== null) throw new ArchivedEntryError();
  if (!access.canShare) {
    throw new AccessDeniedError(
      access.isPrivate ? "In einem privaten Projekt teilt nur der Eigentümer öffentlich." : "Öffentlich teilen darf, wer hier bearbeiten darf.",
    );
  }
  return access;
}

/** Was zum Verwalten eines Links nötig ist. */
export type ManagedShareRef = { createdById: string; projectId: string; topicId: string | null };

/** Kontext je Projekt des Akteurs, gleichzeitig geladen; unbekannte Projekte → null. */
async function shareContexts(actor: Actor, projectIds: Iterable<string>): Promise<Map<string, ProjectAccessContext | null>> {
  const ids = [...new Set(projectIds)];
  const loaded = await Promise.all(ids.map((projectId) => loadProjectContext(actor, projectId)));
  return new Map(ids.map((projectId, i) => [projectId, loaded[i]?.ctx ?? null]));
}

/**
 * Welche der Links darf der Akteur verwalten (ansehen mit Abrufzahlen,
 * widerrufen)? Liefert die Teilmenge in gleicher Reihenfolge. Ein Kontext je
 * Projekt; unbekannte Projekte fallen weg.
 */
export async function filterManageablePublicShares<T extends ManagedShareRef>(actor: Actor, shares: T[]): Promise<T[]> {
  if (actor.kind !== "session" || shares.length === 0) return [];
  return manageableIn(actor, await shareContexts(actor, shares.map((s) => s.projectId)), shares);
}

function manageableIn<T extends ManagedShareRef>(actor: Actor, contexts: Map<string, ProjectAccessContext | null>, shares: T[]): T[] {
  return shares.filter((s) => {
    const ctx = contexts.get(s.projectId);
    return ctx ? canManagePublicShare(actor, ctx, s) : false;
  });
}

/**
 * Bei welchen Links darf der Akteur die Adresse sehen
 * (`canSeePublicShareAddress`: nur eigene, nur Web-Sitzung, nur solange
 * verwaltbar)? Liefert die Teilmenge in gleicher Reihenfolge.
 */
export async function filterPublicSharesWithVisibleAddress<T extends ManagedShareRef>(actor: Actor, shares: T[]): Promise<T[]> {
  if (actor.kind !== "session") return [];
  const own = shares.filter((s) => s.createdById === actor.userId);
  if (own.length === 0) return [];
  const contexts = await shareContexts(actor, own.map((s) => s.projectId));
  return own.filter((s) => {
    const ctx = contexts.get(s.projectId);
    return ctx ? canSeePublicShareAddress(actor, ctx, s) : false;
  });
}

/**
 * Für Listen: verwaltbare Links (wie `filterManageablePublicShares`) und
 * darunter die Ids, deren Adresse der Akteur sehen darf (wie
 * `filterPublicSharesWithVisibleAddress`) — mit einem Kontext je Projekt für
 * beide Fragen statt zweimal geladen.
 */
export async function manageablePublicShares<T extends ManagedShareRef & { id: string }>(
  actor: Actor,
  shares: T[],
): Promise<{ manageable: T[]; addressIds: Set<string> }> {
  const addressIds = new Set<string>();
  if (actor.kind !== "session" || shares.length === 0) return { manageable: [], addressIds };
  const contexts = await shareContexts(actor, shares.map((s) => s.projectId));
  const manageable = manageableIn(actor, contexts, shares);
  for (const s of manageable) {
    const ctx = contexts.get(s.projectId);
    if (ctx && canSeePublicShareAddress(actor, ctx, s)) addressIds.add(s.id);
  }
  return { manageable, addressIds };
}

/** Einen Link verwalten; sonst NotFoundError (keine Auskunft, ob es ihn gibt). */
export async function requirePublicShareManager(actor: Actor, share: ManagedShareRef): Promise<void> {
  const ok = await filterManageablePublicShares(actor, [share]);
  if (ok.length === 0) throw new NotFoundError("Link nicht gefunden.");
}

const SHARE_CREATOR_SELECT = { id: true, role: true, status: true } as const satisfies Prisma.UserSelect;
type ShareCreator = Prisma.UserGetPayload<{ select: typeof SHARE_CREATOR_SELECT }>;

/** Der Ersteller als Akteur für die Regeln — er wird mit seinen Rechten JETZT bewertet. */
function creatorActor(creator: ShareCreator): Actor {
  return { kind: "session", userId: creator.id, userRole: creator.role };
}

/**
 * Die eine Entscheidung „Ersteller trägt den Link noch“ (Regel 8) — für die
 * Einzel- und die Sammelprüfung gleich: gelöscht (kein Ersteller), Projekt
 * fehlt (kein Kontext) oder `publicShareCreatorEntitled` verneint → nein.
 */
function creatorStillEntitled(creator: ShareCreator | undefined, ctx: ProjectAccessContext | null | undefined, topicId: string | null): boolean {
  if (!creator || !ctx) return false;
  return publicShareCreatorEntitled({ userId: creator.id, userRole: creator.role, blocked: creator.status === "BLOCKED" }, ctx, topicId);
}

/**
 * Darf der Ersteller den Link beim Abruf noch tragen (Regel 8,
 * `publicShareCreatorEntitled`)? Für den öffentlichen Abruf ohne Akteur
 * (lib/shares/public.ts): bewertet den ERSTELLER mit seinen Rechten jetzt —
 * gelöscht oder gesperrt → nein.
 */
export async function publicShareStillEntitled(share: ManagedShareRef, db: Db = prisma): Promise<boolean> {
  const creator = await db.user.findUnique({ where: { id: share.createdById }, select: SHARE_CREATOR_SELECT });
  if (!creator) return false;
  const loaded = await loadProjectContext(creatorActor(creator), share.projectId, db);
  return creatorStillEntitled(creator, loaded?.ctx, share.topicId);
}

/**
 * Sammelprüfung zu `publicShareStillEntitled` für Listen: liefert die Ids der
 * Links, die ihr Ersteller noch tragen darf. Gleiche Entscheidung
 * (`creatorStillEntitled`), aber die Ersteller in einer Abfrage und der
 * Kontext nur einmal je (Ersteller, Projekt) statt je Link.
 */
export async function stillEntitledPublicShareIds<T extends ManagedShareRef & { id: string }>(shares: T[], db: Db = prisma): Promise<Set<string>> {
  const ok = new Set<string>();
  if (shares.length === 0) return ok;
  const creators = new Map(
    (await db.user.findMany({ where: { id: { in: [...new Set(shares.map((s) => s.createdById))] } }, select: SHARE_CREATOR_SELECT })).map((c) => [c.id, c]),
  );
  // Ein Akteur-Objekt je Ersteller, damit auch das Merken je Darstellung greift.
  const actors = new Map([...creators.values()].map((c) => [c.id, creatorActor(c)]));
  const pairs = new Map<string, { actor: Actor; projectId: string }>();
  for (const s of shares) {
    const actor = actors.get(s.createdById);
    if (actor) pairs.set(`${s.createdById}|${s.projectId}`, { actor, projectId: s.projectId });
  }
  const entries = [...pairs];
  const loaded = await Promise.all(entries.map(([, p]) => loadProjectContext(p.actor, p.projectId, db)));
  const contexts = new Map(entries.map(([k], i) => [k, loaded[i]?.ctx ?? null]));
  for (const s of shares) {
    if (creatorStillEntitled(creators.get(s.createdById), contexts.get(`${s.createdById}|${s.projectId}`), s.topicId)) ok.add(s.id);
  }
  return ok;
}

/**
 * Transfer-Ablage: wirft AccessDeniedError, wenn der Akteur sie so nicht
 * nutzen darf (Regel in rules.ts, canUseTransfer). Kein Datenbankzugriff —
 * steht hier neben den anderen `require…`-Prüfungen der Dienste.
 */
export function requireTransferAccess(actor: Actor, action: TransferAction): void {
  if (!canUseTransfer(actor, action)) {
    throw new AccessDeniedError(
      action === "read"
        ? "Dieser API-Key darf die Transfer-Ablage nicht lesen."
        : action === "send"
          ? "Dieser API-Key darf nichts in die Transfer-Ablage legen."
          : "Transfer-Einträge lassen sich nur in der Web-Oberfläche verlängern, löschen oder übernehmen.",
    );
  }
}

// ---------------------------------------------------------------------------
// Git über HTTPS und Repo-Zugriffstokens (Regel 9, lib/git/http.ts, lib/git/repo-tokens.ts)
// ---------------------------------------------------------------------------

export type GitRepoRef = RepoTokenRepo & { projectId: string };

/**
 * Recht für Git über HTTPS an einem Repo (`gitRepoRole`): für API-Keys und
 * Sitzungen dasselbe wie `requireContentRole` am Ort, für Repo-Tokens Regel 9.
 * Unsichtbar (auch: Token eines anderen Repos) → NotFoundError; archiviert
 * und mehr als Lesen verlangt → ArchivedProjectError; zu wenig Recht →
 * AccessDeniedError.
 */
export async function requireGitRepoRole(actor: Actor, repo: GitRepoRef, min: MemberRole): Promise<MemberRole> {
  const loaded = await loadProjectContext(actor, repo.projectId);
  if (!loaded) throw new NotFoundError();
  if (repo.topicId && !loaded.ctx.topicIds.includes(repo.topicId)) throw new NotFoundError();
  const role = gitRepoRole(actor, loaded.ctx, repo);
  if (!atLeast(role, "VIEWER")) throw new NotFoundError();
  if (placeArchived(loaded.ctx, repo.topicId) && roleRank(min) > roleRank("VIEWER")) throw archivedPlaceError(loaded.ctx);
  if (!atLeast(role, min)) throw new AccessDeniedError();
  return role;
}

export type RepoTokenAccess = {
  /** Wirksame Rolle am Ort des Repos (mindestens VIEWER). */
  role: MemberRole;
  canCreateRead: boolean;
  canCreateWrite: boolean;
  /** Sieht, widerruft und löscht alle Tokens des Repos (Verwalter des Orts). */
  canManageAll: boolean;
  /** Ort des Repos archiviert (Projekt oder Topic). */
  archived: boolean;
  ctx: ProjectAccessContext;
};

/**
 * Abschnitt „Zugriffstokens“ eines Repos: nur Web-Sitzung (sonst 403), Leserecht
 * am Ort (unsichtbar → 404). Liefert, was der Akteur dort darf.
 */
export async function repoTokenAccess(actor: Actor, repo: GitRepoRef): Promise<RepoTokenAccess> {
  if (actor.kind !== "session") throw new AccessDeniedError("Zugriffstokens lassen sich nur in der Web-Oberfläche verwalten.");
  const { ctx, role } = await loadReadable(actor, repo);
  return {
    role,
    canCreateRead: canCreateRepoToken(actor, ctx, repo, "READ"),
    canCreateWrite: canCreateRepoToken(actor, ctx, repo, "WRITE"),
    canManageAll: canManageAllRepoTokens(actor, ctx, repo),
    archived: placeArchived(ctx, repo.topicId),
    ctx,
  };
}

/** Token anlegen (`canCreateRepoToken`); sonst 404 (unsichtbar), ArchivedProjectError bzw. 403 mit Grund. */
export async function requireRepoTokenCreator(actor: Actor, repo: GitRepoRef, access: ScopeAccess): Promise<RepoTokenAccess> {
  const a = await repoTokenAccess(actor, repo);
  if (access === "READ" ? a.canCreateRead : a.canCreateWrite) return a;
  if (access === "WRITE" && repo.kind !== "HOSTED") throw new AccessDeniedError("Für Spiegel gibt es nur Lese-Tokens — ein Spiegel nimmt keinen Push an.");
  if (access === "WRITE" && a.archived) throw archivedPlaceError(a.ctx);
  throw new AccessDeniedError(access === "WRITE" ? "Ein Schreib-Token braucht Schreibrecht an diesem Repo." : "Kein Zugriff auf dieses Repo.");
}

/** Welche Tokens darf der Akteur sehen, widerrufen und löschen? Teilmenge in gleicher Reihenfolge. */
export function filterManageableRepoTokens<T extends { userId: string }>(actor: Actor, access: RepoTokenAccess, repo: Pick<RepoTokenRepo, "topicId">, tokens: T[]): T[] {
  return tokens.filter((t) => canManageRepoToken(actor, access.ctx, repo, t));
}
