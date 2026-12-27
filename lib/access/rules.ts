/**
 * Rechte-Regeln (docs/architektur.md, „Rechte“) als reine Funktionen — ohne
 * Datenbank, vollständig in tests/access/rules.test.ts geprüft.
 *
 * Rollen aufsteigend: NONE < VIEWER < EDITOR < MANAGER.
 *  1. Projekteigentümer: überall MANAGER. ADMIN ebenso, aber nur in NICHT
 *     privaten Projekten; in privaten zählt er wie ein gewöhnlicher Nutzer.
 *  2. Topic: Topic-Rolle, falls gesetzt (auch niedriger, auch NONE), sonst
 *     Projekt-Rolle.
 *  3. Inhalte direkt am Projekt: Projekt-Rolle.
 *  4. Nur Topic-Rechte: Projekt sichtbar (Name), dazu genau diese Topics.
 *  5. API-Key: Minimum aus Nutzerrecht und Scope (READ → VIEWER,
 *     WRITE → EDITOR). Projekt-Scope gilt für alle Topics. Ohne Scope kein
 *     Zugriff. Verwaltung nie über Keys.
 *  5a. Einzige Ausnahme: Topics ANLEGEN per Key — nur mit eigenem Schalter
 *     am Key, WRITE-Scope am Projekt und Verwaltungsrecht des Nutzers
 *     (canCreateTopic).
 *  5b. Zweite enge Ausnahme: per MCP in ein eigenes Repo COMMITTEN — nur
 *     mit eigenem Schalter am Key, wirksam EDITOR am Ort, HOSTED, nicht
 *     archiviert (canCommitToRepo).
 *  5c. Datei von einer Adresse laden lassen (MCP `url`) — nur mit Schalter
 *     am Key, eingeschaltetem Abruf fremder Adressen der Instanz und
 *     WRITE-Scope (canLoadFileFromUrl). Ziel-Rechte wie Regel 5.
 *  6. Transfer-Ablage (persönlich, an keinem Projekt): Web-Sitzung darf
 *     alles mit den eigenen Einträgen; ein API-Key nur nach seinem eigenen
 *     Transfer-Recht (NONE / SEND / READ_SEND), unabhängig von den Scopes.
 *  7. Archiviertes Projekt: Für JEDEN Akteur (Web-Sitzung, API-Key, Git) ist
 *     die wirksame Rolle an Inhalten höchstens VIEWER — lesen, suchen,
 *     exportieren bleibt, jede Änderung ist gesperrt. Verwaltung nur noch
 *     ansehen (Mitglieder), wiederherstellen und löschen (`archiveAllows`).
 *     Archivieren/wiederherstellen darf, wer das Projekt verwalten darf; in
 *     privaten Projekten nur der Eigentümer (`canArchiveProject`).
 *  7a. Archiviertes Topic: dasselbe für alle Inhalte des Topics
 *     (`placeArchived`, `archiveCap(ctx, topicId)`); Topic-Verwaltung nur
 *     ansehen, wiederherstellen, löschen. Archivieren/wiederherstellen darf,
 *     wer das Topic verwalten darf, nur über Web und nicht im archivierten
 *     Projekt (`canArchiveTopic`).
 *  7b. Einzeln archivierte Notiz bzw. Link: nur dieser Eintrag ist für alle
 *     schreibgeschützt (`entryArchiveBlocks`). Archivieren/wiederherstellen
 *     darf, wer am Ort bearbeiten darf (wirksam EDITOR, auch per API-Key mit
 *     WRITE); nicht in einem archivierten Projekt oder Topic — das
 *     übergeordnete Archiv hat Vorrang (`canArchiveEntry`).
 *  8. Öffentliche Teilen-Links (Notiz, gespeicherter Link, Datei, Grafik,
 *     ganzes Topic): anlegen nur über Web-Sitzung, Instanz-Schalter an, nicht
 *     archiviert, EDITOR am Ort — ein ganzes Topic erst ab MANAGER —, privat
 *     nur der Eigentümer (`canSharePublicly`). Was ein Link zeigt, entscheidet
 *     `publicShareCovers`. Beim Abruf muss der Ersteller das noch dürfen, Archiv ausgenommen
 *     (`publicShareCreatorEntitled`). Verwalten: Ersteller und Verwalter
 *     des Orts (`canManagePublicShare`). Adresse wieder anzeigen: nur der
 *     Ersteller per Web, solange er verwalten darf (`canSeePublicShareAddress`).
 *  9. Repo-Zugriffstoken (Akteur `repoToken`): gilt NUR für Git über HTTPS an
 *     genau einem Repo. Überall sonst ist seine wirksame Rolle NONE
 *     (`keyProjectCap`/`keyTopicCap`), und jede „nur Web-Sitzung“-Regel lehnt
 *     ab. Am eigenen Repo: Minimum aus Token-Recht (READ → VIEWER,
 *     WRITE → EDITOR, Spiegel immer VIEWER), der Rolle des Erstellers als
 *     Person (Regeln 1–4, privat also wie für ihn selbst) und Regel 7
 *     (`repoTokenRole`). Anlegen nur über Web-Sitzung (`canCreateRepoToken`),
 *     verwalten wie Regel 8 (`canManageRepoToken`).
 */
import type { PublicShareKind } from "@/lib/generated/prisma/client";

import type { Actor, MemberRole, ProjectAccessContext, ScopeAccess, TransferAccess } from "./types";

export const ROLE_ORDER = ["NONE", "VIEWER", "EDITOR", "MANAGER"] as const satisfies readonly MemberRole[];

export function roleRank(role: MemberRole): number {
  return ROLE_ORDER.indexOf(role);
}

export function atLeast(role: MemberRole, min: MemberRole): boolean {
  return roleRank(role) >= roleRank(min);
}

export function minRole(a: MemberRole, b: MemberRole): MemberRole {
  return roleRank(a) <= roleRank(b) ? a : b;
}

export function maxRole(a: MemberRole, b: MemberRole): MemberRole {
  return roleRank(a) >= roleRank(b) ? a : b;
}

/** Höchste Rolle, die ein Scope erlaubt. */
export function scopeCap(access: ScopeAccess): MemberRole {
  return access === "WRITE" ? "EDITOR" : "VIEWER";
}

/**
 * Regel 1: Eigentümer immer; Admin nur in NICHT privaten Projekten. In einem
 * privaten Projekt zählt ein Admin wie jeder andere Nutzer — nur Eigentum
 * oder eingetragene Rollen geben ihm Rechte (Wunsch des Eigentümers: Inhalte
 * privater Projekte bleiben auch Admins verborgen).
 */
export function isSuperior(actor: Pick<Actor, "userId" | "userRole">, ctx: Pick<ProjectAccessContext, "ownerId" | "isPrivate">): boolean {
  if (actor.userId === ctx.ownerId) return true;
  return actor.userRole === "ADMIN" && !ctx.isPrivate;
}

/** Recht des NUTZERS (ohne Key-Beschränkung) am Projekt bzw. an Inhalten direkt am Projekt. */
export function userProjectRole(actor: Pick<Actor, "userId" | "userRole">, ctx: ProjectAccessContext): MemberRole {
  if (isSuperior(actor, ctx)) return "MANAGER";
  return ctx.projectRole ?? "NONE";
}

/** Recht des NUTZERS an einem Topic (Regel 2). */
export function userTopicRole(
  actor: Pick<Actor, "userId" | "userRole">,
  ctx: ProjectAccessContext,
  topicId: string,
): MemberRole {
  if (!ctx.topicIds.includes(topicId)) return "NONE";
  if (isSuperior(actor, ctx)) return "MANAGER";
  const topicRole = ctx.topicRoles.get(topicId);
  if (topicRole !== undefined) return topicRole;
  return ctx.projectRole ?? "NONE";
}

/**
 * Obergrenze eines Keys für das Projekt selbst (nur Projekt-Scopes zählen).
 * Web-Sitzung: keine Grenze. Repo-Token (Regel 9): NONE — es hat an Orten
 * nichts zu suchen; sein einziger Weg ist `repoTokenRole` am eigenen Repo.
 */
export function keyProjectCap(actor: Actor, projectId: string): MemberRole {
  if (actor.kind === "session") return "MANAGER";
  if (actor.kind !== "apiKey") return "NONE";
  let cap: MemberRole = "NONE";
  for (const s of actor.scopes) {
    if (s.projectId === projectId) cap = maxRole(cap, scopeCap(s.access));
  }
  return cap;
}

/** Obergrenze eines Keys für ein Topic: Projekt-Scope oder Topic-Scope, das Höhere. */
export function keyTopicCap(actor: Actor, projectId: string, topicId: string): MemberRole {
  if (actor.kind === "session") return "MANAGER";
  if (actor.kind !== "apiKey") return "NONE";
  let cap = keyProjectCap(actor, projectId);
  for (const s of actor.scopes) {
    if (s.topicId === topicId) cap = maxRole(cap, scopeCap(s.access));
  }
  return cap;
}

/**
 * Regel 7/7a: Ist der Ort archiviert — das Projekt oder (mit `topicId`) das
 * Topic? Die eine Frage für jede Archiv-Sperre an einem Ort; ein Topic, das
 * nicht zum Projekt gehört, zählt hier nicht (das lehnen die Aufrufer ab).
 */
export function placeArchived(ctx: Pick<ProjectAccessContext, "archived" | "archivedTopicIds">, topicId?: string | null): boolean {
  return ctx.archived || (!!topicId && ctx.archivedTopicIds.includes(topicId));
}

/**
 * Regel 7: Obergrenze eines archivierten Orts — höchstens VIEWER, für
 * jeden Akteur. Weil alle Schreibwege (Dienste, MCP, Git-Push, Listen der
 * Schreibziele) über die wirksame Rolle entscheiden, folgt die Sperre aus
 * dieser einen Stelle. Ohne `topicId` nur das Projekt.
 */
export function archiveCap(ctx: Pick<ProjectAccessContext, "archived" | "archivedTopicIds">, topicId?: string | null): MemberRole {
  return placeArchived(ctx, topicId) ? "VIEWER" : "MANAGER";
}

/** Wirksame Rolle für Inhalte direkt am Projekt (Regeln 1, 3, 5, 7). */
export function effectiveProjectRole(actor: Actor, ctx: ProjectAccessContext): MemberRole {
  return minRole(minRole(userProjectRole(actor, ctx), keyProjectCap(actor, ctx.projectId)), archiveCap(ctx));
}

/** Wirksame Rolle an einem Topic (Regeln 1, 2, 5, 7). */
export function effectiveTopicRole(actor: Actor, ctx: ProjectAccessContext, topicId: string): MemberRole {
  return minRole(minRole(userTopicRole(actor, ctx, topicId), keyTopicCap(actor, ctx.projectId, topicId)), archiveCap(ctx, topicId));
}

/**
 * Was Verwaltende tun wollen (Regel 7): `change` ändert Projekt, Topics,
 * Mitglieder oder Einstellungen; `view` sieht nur an (Mitgliederliste);
 * `lifecycle` ist Wiederherstellen bzw. Löschen des ganzen Projekts.
 */
export type ManageAction = "change" | "view" | "lifecycle";

/**
 * Regel 7 für die Verwaltung: In einem archivierten Projekt bleibt nur
 * Ansehen, Wiederherstellen und Löschen. Mitglieder ändern ist gesperrt — wer
 * etwas umstellen will, stellt das Projekt erst wieder her; so bleibt der
 * eingefrorene Stand samt Zugriffen nachvollziehbar.
 */
export function archiveAllows(ctx: Pick<ProjectAccessContext, "archived" | "archivedTopicIds">, action: ManageAction, topicId?: string | null): boolean {
  return !placeArchived(ctx, topicId) || action !== "change";
}

/**
 * Archivieren und Wiederherstellen (Regel 7): wer das Projekt verwalten darf
 * (Web-Sitzung, MANAGER nach Regel 1 — Admin also nur in nicht privaten
 * Projekten); in einem PRIVATEN Projekt nur der Eigentümer, wie beim
 * Privat-Schalter.
 */
export function canArchiveProject(actor: Actor, ctx: ProjectAccessContext): boolean {
  if (actor.kind !== "session") return false;
  if (ctx.isPrivate) return actor.userId === ctx.ownerId;
  return userProjectRole(actor, ctx) === "MANAGER";
}

/**
 * Regel 7a — Topic archivieren bzw. wiederherstellen: wer das Topic
 * verwalten darf (`canManageTopic`: MANAGER am Topic, nur Web-Sitzung — wie
 * die Topic-Einstellungen; per API-Key also nie, Verwaltung bleibt Web).
 * Nicht im archivierten Projekt: Dort hat das Projekt-Archiv Vorrang, der
 * eigene Zustand des Topics bleibt eingefroren, bis das Projekt zurück ist.
 */
export function canArchiveTopic(actor: Actor, ctx: ProjectAccessContext, topicId: string): boolean {
  if (ctx.archived) return false;
  return canManageTopic(actor, ctx, topicId);
}

/**
 * Regel 7b — Notiz bzw. Link einzeln archivieren oder wiederherstellen: wer
 * am Ort bearbeiten darf (wirksam EDITOR, also wie Löschen; per API-Key mit
 * WRITE-Scope). Nicht, solange Projekt oder Topic archiviert sind — das
 * übergeordnete Archiv hat Vorrang (dort ist ohnehin alles nur lesbar).
 */
export function canArchiveEntry(actor: Actor, ctx: ProjectAccessContext, topicId: string | null | undefined): boolean {
  if (topicId && !ctx.topicIds.includes(topicId)) return false;
  if (placeArchived(ctx, topicId)) return false;
  return atLeast(effectiveContentRole(actor, ctx, topicId), "EDITOR");
}

/**
 * Regel 7b — sperrt das einzelne Archiv diesen Zugriff? Ja, wenn der Eintrag
 * archiviert ist und mehr als Lesen verlangt wird (oder `changes`: Lesen
 * genügt sonst, ändert aber Merker am Eintrag, z. B. Termin eintragen).
 * Persönliche Merker, die nur der Person gehören (Wiedervorlage), fragen
 * mit VIEWER ohne `changes` und bleiben erlaubt — wie im archivierten Projekt.
 */
export function entryArchiveBlocks(entry: { archived: boolean }, min: MemberRole, opts: { changes?: boolean } = {}): boolean {
  return entry.archived && (opts.changes === true || roleRank(min) > roleRank("VIEWER"));
}

/** Wirksame Rolle für einen Inhalt mit optionalem Topic. */
export function effectiveContentRole(actor: Actor, ctx: ProjectAccessContext, topicId: string | null | undefined): MemberRole {
  return topicId ? effectiveTopicRole(actor, ctx, topicId) : effectiveProjectRole(actor, ctx);
}

/**
 * Rolle aus Mitgliedschaft bzw. Eigentum allein — ohne die Allmacht der
 * Instanz-Rolle ADMIN. Für „Orte, in denen ich mitarbeite“ (Erinnerungen an
 * nicht zugewiesene Aufgaben): Ein Admin sieht alles, arbeitet aber nicht
 * überall mit.
 */
export function memberContentRole(actor: Actor, ctx: ProjectAccessContext, topicId: string | null | undefined): MemberRole {
  return effectiveContentRole({ ...actor, userRole: "USER" }, ctx, topicId);
}

/** Topics, die der Akteur lesen darf (Regel 4). */
export function visibleTopicIds(actor: Actor, ctx: ProjectAccessContext): string[] {
  return ctx.topicIds.filter((id) => atLeast(effectiveTopicRole(actor, ctx, id), "VIEWER"));
}

/**
 * Darf der Akteur das Projekt überhaupt sehen? Ja, wenn er Inhalte am
 * Projekt lesen darf ODER mindestens ein Topic (dann nur Name und diese
 * Topics, Regel 4).
 */
export function canSeeProject(actor: Actor, ctx: ProjectAccessContext): boolean {
  return atLeast(effectiveProjectRole(actor, ctx), "VIEWER") || visibleTopicIds(actor, ctx).length > 0;
}

/**
 * Verwaltung (Mitglieder, Einstellungen, Löschen) eines Projekts: MANAGER
 * und ausschließlich über eine Web-Sitzung (Regel 5).
 */
export function canManageProject(actor: Actor, ctx: ProjectAccessContext): boolean {
  return actor.kind === "session" && userProjectRole(actor, ctx) === "MANAGER";
}

/** Verwaltung eines Topics (Mitglieder, Umbenennen, Löschen). */
export function canManageTopic(actor: Actor, ctx: ProjectAccessContext, topicId: string): boolean {
  return actor.kind === "session" && userTopicRole(actor, ctx, topicId) === "MANAGER";
}

/**
 * Topics anlegen ist Projektverwaltung: Der NUTZER braucht MANAGER am
 * Projekt (in privaten Projekten zählt ein Admin dabei nicht, Regel 1).
 *
 * Enge Ausnahme von Regel 5 (Wunsch des Eigentümers: Assistent legt je
 * Thema ein Topic an): Ein API-Key darf es zusätzlich nur, wenn
 * - sein eigener Schalter `topicCreate` an ist (Standard aus) und
 * - er am PROJEKT einen WRITE-Scope hat — ein Scope nur auf einzelne
 *   Topics reicht nicht. Weil ein Projekt-Scope für alle Topics gilt, darf
 *   der Key das neue Topic danach sofort beschreiben.
 * Alles andere (Topics umbenennen/löschen, Mitglieder, Projekte, Keys)
 * bleibt über Keys gesperrt.
 */
export function canCreateTopic(actor: Actor, ctx: ProjectAccessContext): boolean {
  if (ctx.archived) return false;
  if (userProjectRole(actor, ctx) !== "MANAGER") return false;
  if (actor.kind === "session") return true;
  if (actor.kind !== "apiKey") return false;
  return actor.topicCreate === true && keyProjectCap(actor, ctx.projectId) === "EDITOR";
}

/**
 * Kommt `canCreateTopic` für diesen Key überhaupt in Frage (Schalter an und
 * irgendein Projekt-WRITE-Scope)? Nur für die Werkzeugliste; die eigentliche
 * Entscheidung je Projekt trifft `canCreateTopic`.
 */
export function keyMayCreateTopics(actor: Actor): boolean {
  if (actor.kind === "session") return true;
  if (actor.kind !== "apiKey") return false;
  return actor.topicCreate === true && actor.scopes.some((s) => s.projectId !== undefined && s.access === "WRITE");
}

/** Art eines Repos, soweit für Rechte nötig (Spiegel sind immer schreibgeschützt). */
export type RepoKindForAccess = "HOSTED" | "MIRROR";

/**
 * Regel 5b — Commit in ein Repo über die App (MCP `commit_repo_files`).
 *
 * Web-Sitzung: wie Push — wirksame Rolle am Ort mindestens EDITOR und ein
 * eigenes Repo (HOSTED).
 *
 * Enge Ausnahme von Regel 5 für API-Keys (Wunsch des Eigentümers: ein
 * Assistent soll erzeugten Code direkt ins Repo schreiben können statt nur
 * als ZIP). Ein Key darf es nur, wenn ALLE gelten:
 * - sein eigener Schalter `repoWrite` ist an (Standard aus),
 * - die wirksame Rolle am Ort des Repos ist mindestens EDITOR — also
 *   WRITE-Scope am Ort UND Bearbeitungsrecht des Nutzers,
 * - das Repo ist HOSTED (kein Spiegel),
 * - das Projekt ist nicht archiviert (Regel 7 deckelt ohnehin auf VIEWER).
 * Ein Key OHNE Schalter darf weiterhin per Git-HTTP pushen (Regel 5): Der
 * Schalter betrifft nur den Schreibweg über MCP, damit ein Modell, das einen
 * gewöhnlichen Schreib-Key bedient, Repos nicht unbemerkt ändern kann.
 */
export function canCommitToRepo(
  actor: Actor,
  ctx: ProjectAccessContext,
  repo: { kind: RepoKindForAccess; topicId: string | null | undefined },
): boolean {
  if (placeArchived(ctx, repo.topicId) || repo.kind !== "HOSTED") return false;
  if (repo.topicId && !ctx.topicIds.includes(repo.topicId)) return false;
  // Repo-Token: nur Git-HTTP (Regel 9), nie der Schreibweg über die App.
  if (actor.kind === "repoToken") return false;
  if (actor.kind === "apiKey" && actor.repoWrite !== true) return false;
  return atLeast(effectiveContentRole(actor, ctx, repo.topicId), "EDITOR");
}

/**
 * Kommt `canCommitToRepo` für diesen Key überhaupt in Frage (Schalter an und
 * irgendein WRITE-Scope)? Nur für die Werkzeugliste; ob der Nutzer dort auch
 * EDITOR ist, prüft MCP zusätzlich über die sichtbaren Orte, die eigentliche
 * Entscheidung je Repo trifft `canCommitToRepo`.
 */
export function keyMayCommitToRepos(actor: Actor): boolean {
  if (actor.kind === "session") return true;
  if (actor.kind !== "apiKey") return false;
  return actor.repoWrite === true && actor.scopes.some((s) => s.access === "WRITE");
}

/**
 * Regel 5c — Datei von einer Adresse laden lassen (MCP `upload_file` /
 * `replace_file` mit `url`): Der Server holt eine fremde Adresse, die ein
 * Modell gewählt hat. Das ist ein Abflusskanal — ein durch Prompt-Injection
 * verleitetes Modell könnte gelesene Inhalte in die Adresse schreiben. Deshalb
 * nur, wenn ALLE gelten:
 * - die Instanz ruft überhaupt fremde Adressen ab (Schalter „Zielseiten
 *   gespeicherter Links abrufen“ in der Verwaltung, `pageFetchEnabled`),
 * - der Key hat den eigenen Schalter `fileFromUrl` (Standard aus),
 * - der Key hat irgendwo einen WRITE-Scope (ohne Schreibrecht gibt es
 *   nichts zu speichern).
 * Ob am konkreten Ziel geschrieben werden darf, entscheiden wie immer die
 * Dienste (EDITOR am Ort, Regel 5). Web-Sitzungen haben diesen Weg nicht.
 */
export function canLoadFileFromUrl(actor: Actor, instance: { pageFetchEnabled: boolean }): boolean {
  if (!instance.pageFetchEnabled) return false;
  if (actor.kind !== "apiKey") return false;
  return actor.fileFromUrl === true && actor.scopes.some((s) => s.access === "WRITE");
}

/** Projekte anlegen darf jeder angemeldete Nutzer — nur über Web. */
export function canCreateProject(actor: Actor): boolean {
  return actor.kind === "session";
}

/** Instanzverwaltung (Nutzer einladen/sperren/Rolle): nur ADMIN über Web. */
export function canAdministrate(actor: Actor): boolean {
  return actor.kind === "session" && actor.userRole === "ADMIN";
}

/**
 * Nutzer löschen: nur ADMIN über Web und nie sich selbst. Ob die Person
 * noch nichts hinterlassen hat und nicht der letzte Admin ist, entscheidet
 * der Dienst in seiner Transaktion (`lib/users/deletion.ts`).
 */
export function canDeleteUser(actor: Actor, targetUserId: string): boolean {
  return canAdministrate(actor) && actor.userId !== targetUserId;
}

/**
 * Projekt privat schalten (ein und aus): nur der EIGENTÜMER über die
 * Web-Sitzung. Kein Manager — sonst könnte ein Mitglied Admins Einblick
 * geben oder nehmen —, kein Admin, kein API-Key.
 */
export function canSetProjectPrivacy(actor: Actor, ctx: Pick<ProjectAccessContext, "ownerId" | "archived">): boolean {
  return !ctx.archived && actor.kind === "session" && actor.userId === ctx.ownerId;
}

/**
 * Private Projekte als Admin auflisten (nur Id, Name, Eigentümer,
 * Anlagedatum) und ohne Einblick löschen: Admin über die Web-Sitzung. Der
 * Admin soll Speicher und verwaiste Projekte aufräumen können, ohne Inhalte
 * zu sehen.
 */
export function canOverseePrivateProjects(actor: Actor): boolean {
  return canAdministrate(actor);
}

/** Löschen ohne Einblick: nur private Projekte, nur Admin über Web. */
export function canDeletePrivateProjectAsAdmin(actor: Actor, ctx: Pick<ProjectAccessContext, "isPrivate">): boolean {
  return ctx.isPrivate && canOverseePrivateProjects(actor);
}

/** Was mit der eigenen Transfer-Ablage geschehen soll. */
export type TransferAction = "send" | "read" | "manage";

/** Transfer-Recht des Akteurs: Web-Sitzung voll, API-Key nach seinem Recht (fehlt = NONE), Repo-Token nie. */
export function transferAccessOf(actor: Actor): TransferAccess {
  if (actor.kind === "session") return "READ_SEND";
  if (actor.kind === "apiKey") return actor.transfer ?? "NONE";
  return "NONE";
}

/**
 * Export eines Projekts/Topics als ZIP (lib/export): nur über die
 * Web-Sitzung. Ein API-Key ist für einzelne Zugriffe eines Assistenten
 * gedacht; ein Komplett-Abzug darüber wäre ein stiller Massenabfluss.
 * Welche Inhalte hineinkommen, entscheidet trotzdem das Leserecht.
 */
export function canExportContent(actor: Actor): boolean {
  return actor.kind === "session";
}

/**
 * Sicherung nach GitHub einrichten, ändern oder entfernen (lib/github-backup):
 * Verwaltungsrecht am Ort (wirksame Rolle MANAGER, Topic nach Regel 2) und
 * nur über die Web-Sitzung — Ziel und Token sind über API-Keys nie
 * erreichbar. In einem PRIVATEN Projekt nur der Eigentümer: Das Ziel lässt
 * Inhalte die Instanz verlassen; das soll in einem privaten Projekt nur
 * entscheiden, wem es gehört (auch kein Projekt-Manager).
 */
export function canConfigureGithubBackup(actor: Actor, ctx: ProjectAccessContext, topicId: string | null | undefined): boolean {
  if (actor.kind !== "session") return false;
  if (placeArchived(ctx, topicId)) return false;
  if (topicId && !ctx.topicIds.includes(topicId)) return false;
  if (ctx.isPrivate) return actor.userId === ctx.ownerId;
  const role = topicId ? userTopicRole(actor, ctx, topicId) : userProjectRole(actor, ctx);
  return role === "MANAGER";
}

/**
 * Sicherung nach GitHub auslösen (Knopf, MCP-Werkzeug `backup_to_github`):
 * wirksame Rolle ab EDITOR am Ort — über einen API-Key also nur mit
 * WRITE-Scope. Stößt nur den Lauf des hinterlegten Ziels an; Ziel und Token
 * bleiben unerreichbar.
 */
export function canRunGithubBackup(actor: Actor, ctx: ProjectAccessContext, topicId: string | null | undefined): boolean {
  if (topicId && !ctx.topicIds.includes(topicId)) return false;
  return atLeast(effectiveContentRole(actor, ctx, topicId), "EDITOR");
}

/** Repo, soweit die Regeln des Push-Ziels es brauchen. */
export type PushTargetRepo = { kind: RepoKindForAccess; topicId: string | null | undefined };

/**
 * Push-Ziel eines eigenen Repos einrichten, ändern, entfernen und „Brain-Stand
 * erzwingen“ (lib/git/push-mirror): wie die Sicherung nach GitHub — nur über
 * die Web-Sitzung, Verwaltungsrecht am Ort des Repos (MANAGER), in einem
 * PRIVATEN Projekt nur der Eigentümer. Anders als beim Spiegel (der Inhalte
 * HEREIN holt und deshalb EDITOR genügt) verlässt hier der ganze Verlauf die
 * Instanz Richtung eines frei wählbaren Servers; das entscheidet, wer den Ort
 * verwaltet. Erzwingen überschreibt fremde Commits am Ziel und gehört deshalb
 * in dieselbe Hand. Nur eigene Repos (kein Spiegel), nicht im Archiv.
 */
export function canConfigurePushTarget(actor: Actor, ctx: ProjectAccessContext, repo: PushTargetRepo): boolean {
  if (repo.kind !== "HOSTED") return false;
  if (actor.kind !== "session" || placeArchived(ctx, repo.topicId)) return false;
  if (repo.topicId && !ctx.topicIds.includes(repo.topicId)) return false;
  if (ctx.isPrivate) return actor.userId === ctx.ownerId;
  const role = repo.topicId ? userTopicRole(actor, ctx, repo.topicId) : userProjectRole(actor, ctx);
  return role === "MANAGER";
}

/**
 * „Jetzt übertragen“: wirksame Rolle ab EDITOR — wer pushen darf, löst den
 * Lauf ohnehin mit jedem Push aus. Ziel und Token bleiben unerreichbar.
 */
export function canRunPushTarget(actor: Actor, ctx: ProjectAccessContext, repo: PushTargetRepo): boolean {
  if (repo.kind !== "HOSTED" || placeArchived(ctx, repo.topicId)) return false;
  if (repo.topicId && !ctx.topicIds.includes(repo.topicId)) return false;
  return atLeast(effectiveContentRole(actor, ctx, repo.topicId), "EDITOR");
}

/**
 * „Stand vom Ziel holen“: schreibt ins Brain-Repo, also Schreibrecht (EDITOR)
 * am Ort, nur über die Web-Sitzung. Kein Verwaltungsrecht nötig: Das Ziel hat
 * ein Verwalter festgelegt, das Holen überschreibt nichts (nur Fast-Forward
 * oder ein eigener Branch `ziel/<branch>`), und wer EDITOR ist, könnte
 * denselben Stand auch selbst pushen. Über API-Keys nicht — ein Assistent soll
 * keinen fremden Stand ins Repo ziehen (Regel 5b regelt seinen Schreibweg).
 */
export function canPullFromPushTarget(actor: Actor, ctx: ProjectAccessContext, repo: PushTargetRepo): boolean {
  return actor.kind === "session" && canRunPushTarget(actor, ctx, repo);
}

/**
 * Regel 8 — Öffentlicher Teilen-Link (lib/shares) ANLEGEN für einen Inhalt
 * (Notiz, gespeicherter Link, Datei, Grafik) am Ort (Projekt bzw. Topic
 * `topicId`) oder für das Topic selbst (`kind: "TOPIC"`). Alle Bedingungen
 * zugleich:
 * - nur über die Web-Sitzung (nie per API-Key/MCP: ein Assistent soll keine
 *   Inhalte ins offene Netz stellen können),
 * - der Instanz-Schalter ist an (`enabled`, Standard aus),
 * - das Projekt ist nicht archiviert (Regel 7 deckelt ohnehin auf VIEWER),
 * - wirksame Rolle am Ort mindestens EDITOR (wer ändern darf, darf auch
 *   zeigen) — in einem PRIVATEN Projekt nur der Eigentümer: Das Projekt
 *   verlässt damit die Instanz; das entscheidet nur, wem es gehört,
 * - ein ganzes Topic erst ab MANAGER: Der Link zeigt auch, was ANDERE dort
 *   später ablegen — das entscheidet, wer den Ort verwaltet (die vorsichtigere
 *   Auslegung, docs/komponenten/teilen-links.md).
 */
export function canSharePublicly(
  actor: Actor,
  ctx: ProjectAccessContext,
  topicId: string | null | undefined,
  opts: { enabled: boolean; kind?: PublicShareKind },
): boolean {
  if (actor.kind !== "session" || !opts.enabled || placeArchived(ctx, topicId)) return false;
  if (topicId && !ctx.topicIds.includes(topicId)) return false;
  if (opts.kind === "TOPIC" && !topicId) return false;
  if (ctx.isPrivate) return actor.userId === ctx.ownerId;
  return atLeast(effectiveContentRole(actor, ctx, topicId), opts.kind === "TOPIC" ? "MANAGER" : "EDITOR");
}

/** Worauf eine Freigabe zeigt: Art, Ziel-Id (bei TOPIC die des Topics) und Ort beim Anlegen. */
export type PublicShareScope = { kind: PublicShareKind; targetId: string; projectId: string; topicId: string | null };

/** Ein Eintrag, den der öffentliche Pfad ausliefern will — Ort und Archiv, wie sie JETZT in der Datenbank stehen. */
export type PublicEntryRef = {
  type: Exclude<PublicShareKind, "TOPIC">;
  id: string;
  projectId: string;
  topicId: string | null;
  /** Dateien und Grafiken lassen sich nicht einzeln archivieren: null. */
  archivedAt: Date | null;
  /** Anhang (Ordner der Notiz-Anhänge), den keine sichtbare Notiz des Topics mehr einbindet. */
  unusedAttachment?: boolean;
};

/**
 * Regel 8 — WAS ein öffentlicher Link zeigt (die eine Entscheidung für jede
 * öffentliche Auslieferung, je Anfrage neu):
 * - Einzelner Inhalt: genau dieser, solange er noch am Ort der Freigabe liegt.
 *   Ein später archivierter Eintrag bleibt sichtbar (bestehende Links laufen
 *   weiter, wie im Archiv des Orts).
 * - Topic: jeder Eintrag, der jetzt in genau diesem Topic liegt und nicht
 *   einzeln archiviert ist. Anhänge nur, solange eine sichtbare Notiz sie
 *   einbindet — sonst bliebe das Bild einer archivierten Notiz abrufbar.
 *   Repos gibt es hier als Art nicht — sie sind nie öffentlich.
 */
export function publicShareCovers(share: PublicShareScope, entry: PublicEntryRef): boolean {
  if (entry.projectId !== share.projectId || (entry.topicId ?? null) !== (share.topicId ?? null)) return false;
  if (share.kind === "TOPIC") return share.topicId !== null && share.targetId === share.topicId && entry.archivedAt === null && !entry.unusedAttachment;
  return entry.type === share.kind && entry.id === share.targetId;
}

/**
 * Regel 8 beim ABRUF: Ein bestehender Link gilt nur, solange sein Ersteller
 * ihn jetzt noch anlegen dürfte — mit einer Ausnahme: Archivieren beendet ihn
 * nicht (bestehende Links laufen bis zu ihrem Ablauf weiter, neue sind nicht
 * anlegbar). Gesperrte Ersteller (`blocked`) nie. So erlischt ein Link von
 * selbst, wenn der Ersteller sein Recht am Ort verliert oder das Projekt
 * privat wird und er nicht der Eigentümer ist. Bewertet als Web-Sitzung des
 * Erstellers, ohne Key-Grenzen.
 */
export function publicShareCreatorEntitled(
  creator: { userId: string; userRole: Actor["userRole"]; blocked: boolean },
  ctx: ProjectAccessContext,
  topicId: string | null | undefined,
  kind?: PublicShareKind,
): boolean {
  if (creator.blocked) return false;
  const actor: Actor = { kind: "session", userId: creator.userId, userRole: creator.userRole };
  // Archiv (Projekt wie Topic) ausgenommen: bestehende Links laufen weiter.
  return canSharePublicly(actor, { ...ctx, archived: false, archivedTopicIds: [] }, topicId, { enabled: true, kind });
}

/**
 * Regel 8 — Teilen-Links VERWALTEN (Liste mit Abrufzahlen ansehen,
 * widerrufen): der Ersteller selbst und wer den Ort verwaltet (MANAGER nach
 * Regel 1/2, also Admin nur in nicht privaten Projekten); nur Web-Sitzung.
 * Gilt auch im archivierten Projekt — Widerrufen verringert, was öffentlich
 * ist, und ist deshalb keine Änderung im Sinne von Regel 7.
 */
export function canManagePublicShare(actor: Actor, ctx: ProjectAccessContext, share: { createdById: string; topicId: string | null }): boolean {
  if (actor.kind !== "session") return false;
  if (share.topicId && !ctx.topicIds.includes(share.topicId)) return false;
  // Der Ersteller nur, solange er den Ort noch lesen darf — sonst verriete die Liste Titel und Ort.
  if (actor.userId === share.createdById && atLeast(effectiveContentRole(actor, ctx, share.topicId), "VIEWER")) return true;
  return share.topicId ? canManageTopic(actor, ctx, share.topicId) : canManageProject(actor, ctx);
}

/**
 * Regel 8 — ADRESSE eines Teilen-Links wieder anzeigen (Entscheidung des
 * Eigentümers vom 15.12.2026, docs/komponenten/teilen-links.md): nur der
 * Ersteller selbst, nur in der Web-Sitzung und nur, solange er den Link
 * verwalten darf (`canManagePublicShare`, also den Ort noch lesen kann).
 * Verwalter und Admins sehen fremde Links ohne Adresse — sie können sie
 * widerrufen, aber nicht selbst weitergeben. API-Keys (MCP) nie: Ein
 * Assistent soll keine öffentlichen Adressen einsammeln können.
 */
export function canSeePublicShareAddress(actor: Actor, ctx: ProjectAccessContext, share: { createdById: string; topicId: string | null }): boolean {
  if (actor.kind !== "session" || actor.userId !== share.createdById) return false;
  return canManagePublicShare(actor, ctx, share);
}

/**
 * Posteingang (lib/mail): das EIGENE IMAP-Postfach verbinden, lesen und Mails
 * daraus übernehmen — nur über die Web-Sitzung. API-Keys (MCP) bekommen
 * keinen Zugriff: Ein Postfach enthält fremde Post, die nie automatisch
 * zu einem Assistenten fließen soll. Ein fremdes Postfach gibt es in keiner
 * Rolle, auch nicht für Admins — die Dienste lesen immer nur das Konto des
 * Akteurs selbst. Übernommene Notizen sind danach normale Inhalte.
 */
export function canUseMailInbox(actor: Actor): boolean {
  return actor.kind === "session";
}

/**
 * Darf der Akteur seine EIGENE Transfer-Ablage so nutzen? (Wem ein Eintrag
 * gehört, prüft der Dienst.) Ablegen (`send`) ab SEND, Lesen (`read`, auch
 * Inhalt) nur READ_SEND. Verlängern, Löschen und Übernehmen (`manage`) nur
 * über die Web-Sitzung — ein Key, den ein Modell bedient, soll nichts
 * entfernen oder verschieben können.
 */
export function canUseTransfer(actor: Actor, action: TransferAction): boolean {
  if (actor.kind === "session") return true;
  const access = transferAccessOf(actor);
  if (action === "send") return access === "SEND" || access === "READ_SEND";
  if (action === "read") return access === "READ_SEND";
  return false;
}

// ---------------------------------------------------------------------------
// Regel 9 — Repo-Zugriffstokens (lib/git/repo-tokens.ts)
// ---------------------------------------------------------------------------

/** Repo, soweit die Regeln der Zugriffstokens es brauchen. */
export type RepoTokenRepo = { id: string; kind: RepoKindForAccess; topicId: string | null | undefined };

/** Höchste Rolle, die ein Token-Recht an diesem Repo erlaubt: Spiegel nur lesen. */
export function repoTokenCap(access: ScopeAccess, kind: RepoKindForAccess): MemberRole {
  return kind === "MIRROR" ? "VIEWER" : scopeCap(access);
}

/**
 * Regel 9 — wirksame Rolle eines Repo-Tokens an EINEM Repo (Git-HTTP).
 * NONE für jedes andere Repo und für jeden anderen Akteur. Am eigenen Repo
 * das Minimum aus
 * - dem Recht des Tokens (READ → VIEWER, WRITE → EDITOR; Spiegel VIEWER),
 * - der Rolle des Erstellers als Person am Ort des Repos (Regeln 1–4: in
 *   privaten Projekten zählt ein Admin wie jeder andere — über ein Token
 *   gewinnt er nichts),
 * - Regel 7 (archiviert → höchstens VIEWER).
 * Weil der Kontext bei jedem Aufruf frisch geladen wird, wirken entzogene
 * Rollen, Archivieren und Verschieben des Repos sofort.
 */
export function repoTokenRole(actor: Actor, ctx: ProjectAccessContext, repo: RepoTokenRepo): MemberRole {
  if (actor.kind !== "repoToken" || actor.repoId !== repo.id) return "NONE";
  if (repo.topicId && !ctx.topicIds.includes(repo.topicId)) return "NONE";
  const person = { userId: actor.userId, userRole: actor.userRole };
  const userRole = repo.topicId ? userTopicRole(person, ctx, repo.topicId) : userProjectRole(person, ctx);
  return minRole(minRole(userRole, repoTokenCap(actor.access, repo.kind)), archiveCap(ctx, repo.topicId));
}

/**
 * Wirksame Rolle für Git über HTTPS (clone/fetch/push) an einem Repo: für
 * Repo-Tokens Regel 9, für alle anderen Akteure unverändert die Rolle am Ort
 * (Regeln 1–7; API-Keys also nach ihren Scopes).
 */
export function gitRepoRole(actor: Actor, ctx: ProjectAccessContext, repo: RepoTokenRepo): MemberRole {
  if (actor.kind === "repoToken") return repoTokenRole(actor, ctx, repo);
  return effectiveContentRole(actor, ctx, repo.topicId);
}

/**
 * Regel 9 — Token ANLEGEN: nur über die Web-Sitzung (nie per API-Key, MCP
 * oder Token). Lese-Token braucht wirksam VIEWER am Ort des Repos,
 * Schreib-Token EDITOR (im Archiv also nur Lese-Tokens); für Spiegel nur
 * Lese-Tokens. Private Projekte wie für die Person selbst.
 */
export function canCreateRepoToken(actor: Actor, ctx: ProjectAccessContext, repo: RepoTokenRepo, access: ScopeAccess): boolean {
  if (actor.kind !== "session") return false;
  if (repo.topicId && !ctx.topicIds.includes(repo.topicId)) return false;
  if (access === "WRITE" && repo.kind !== "HOSTED") return false;
  return atLeast(effectiveContentRole(actor, ctx, repo.topicId), access === "WRITE" ? "EDITOR" : "VIEWER");
}

/**
 * Regel 9 — ALLE Tokens eines Repos sehen, widerrufen und löschen (nie den Klartext,
 * den gibt es nicht mehr): wer den Ort verwaltet (MANAGER nach Regel 1/2,
 * Admin also nur in nicht privaten Projekten), nur Web-Sitzung — dieselbe
 * Abstufung wie bei öffentlichen Teilen-Links (Regel 8): Bearbeiter ändern
 * Inhalte, über fremde Zugänge entscheidet der Verwalter.
 */
export function canManageAllRepoTokens(actor: Actor, ctx: ProjectAccessContext, repo: Pick<RepoTokenRepo, "topicId">): boolean {
  if (actor.kind !== "session") return false;
  if (repo.topicId && !ctx.topicIds.includes(repo.topicId)) return false;
  return repo.topicId ? canManageTopic(actor, ctx, repo.topicId) : canManageProject(actor, ctx);
}

/**
 * Regel 9 — EIN Token sehen, widerrufen und löschen: der Ersteller, solange er das
 * Repo noch lesen darf (sonst verriete die Liste Namen am Ort), und wer
 * `canManageAllRepoTokens` erfüllt. Nur Web-Sitzung; auch im Archiv
 * (Widerrufen und Löschen verringern Zugriff, Regel 7 sperrt das nicht).
 */
export function canManageRepoToken(actor: Actor, ctx: ProjectAccessContext, repo: Pick<RepoTokenRepo, "topicId">, token: { userId: string }): boolean {
  if (actor.kind !== "session") return false;
  if (repo.topicId && !ctx.topicIds.includes(repo.topicId)) return false;
  if (actor.userId === token.userId && atLeast(effectiveContentRole(actor, ctx, repo.topicId), "VIEWER")) return true;
  return canManageAllRepoTokens(actor, ctx, repo);
}
