/**
 * Repos: Commit über die App (Regel 5b), Git über HTTPS und
 * Repo-Zugriffstokens (Regel 9, lib/git/http.ts, lib/git/repo-tokens.ts).
 */
import type { MemberRole } from "@/lib/generated/prisma/client";
import { AccessDeniedError, NotFoundError } from "@/lib/errors";

import {
  atLeast,
  placeArchived,
  canCommitToRepo,
  canCreateRepoToken,
  canManageAllRepoTokens,
  canManageRepoToken,
  gitRepoRole,
  type RepoTokenRepo,
  roleRank,
  type RepoKindForAccess,
} from "./rules";
import type { Actor, ProjectAccessContext, ScopeAccess } from "./types";
import { archivedPlaceError, loadProjectContext, loadReadable } from "./context";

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
