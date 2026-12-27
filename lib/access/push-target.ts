/**
 * Push-Ziel eigener Repos (lib/git/push-mirror).
 */
import type { MemberRole } from "@/lib/generated/prisma/client";
import { AccessDeniedError, ArchivedProjectError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

import { placeArchived, canConfigurePushTarget, canPullFromPushTarget, canRunPushTarget, type RepoKindForAccess } from "./rules";
import type { Actor } from "./types";
import { archivedPlaceError, loadProjectContext, loadReadable } from "./context";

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
