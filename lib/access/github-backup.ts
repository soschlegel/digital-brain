/**
 * Sicherung nach GitHub (lib/github-backup).
 */
import type { MemberRole } from "@/lib/generated/prisma/client";
import { AccessDeniedError, ArchivedProjectError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

import { placeArchived, canConfigureGithubBackup, canRunGithubBackup } from "./rules";
import type { Actor } from "./types";
import { archivedPlaceError, loadProjectContext, loadReadable, type ContentTarget } from "./context";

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
