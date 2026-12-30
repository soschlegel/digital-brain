/**
 * Verwalten von Projekten und Topics: Einstellungen, Mitglieder, Anlegen,
 * Archivieren.
 */
import type { Topic } from "@/lib/generated/prisma/client";
import { AccessDeniedError, ArchivedProjectError, NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

import { archiveAllows, canArchiveTopic, canCreateTopic, canManageTopic, type ManageAction } from "./rules";
import type { Actor } from "./types";
import { archivedPlaceError } from "./context";
import { requireProjectView, type ProjectView } from "./views";

/** Projekt-Sicht zu einer Topic-Id; `topic` fehlt, wenn es verborgen ist. Unbekannte Id und unsichtbares Projekt melden dasselbe. */
async function viewOfTopic(actor: Actor, topicId: string): Promise<{ view: ProjectView; topic: Topic | undefined }> {
  const t = await prisma.topic.findUnique({ where: { id: topicId }, select: { projectId: true } });
  if (!t) throw new NotFoundError();
  const view = await requireProjectView(actor, t.projectId);
  return { view, topic: view.topics.find((x) => x.id === topicId) };
}

async function requireVisibleTopic(actor: Actor, topicId: string): Promise<{ view: ProjectView; topic: Topic }> {
  const { view, topic } = await viewOfTopic(actor, topicId);
  if (!topic) throw new NotFoundError();
  return { view, topic };
}

/**
 * Topic löschen ist Projektverwaltung: Wer das Projekt verwaltet, darf es auch
 * bei einem für ihn verborgenen Topic. Alle anderen bekommen 403 nur, wenn sie
 * das Topic sehen, sonst 404.
 */
export async function requireTopicDeleter(actor: Actor, topicId: string): Promise<void> {
  const { view, topic } = await viewOfTopic(actor, topicId);
  if (!view.canManage) throw topic ? new AccessDeniedError() : new NotFoundError();
  if (!archiveAllows(view.ctx, "change")) throw new ArchivedProjectError();
}

/**
 * Topic archivieren bzw. wiederherstellen (Regel 7a, `canArchiveTopic`).
 * Unsichtbar → 404; archiviertes Projekt → ArchivedProjectError; sonst ohne
 * Verwaltungsrecht 403.
 */
export async function requireTopicArchiver(actor: Actor, topicId: string): Promise<{ view: ProjectView; topic: Topic }> {
  const { view, topic } = await requireVisibleTopic(actor, topicId);
  if (canArchiveTopic(actor, view.ctx, topicId)) return { view, topic };
  if (view.ctx.archived) throw new ArchivedProjectError();
  throw new AccessDeniedError(actor.kind === "session" ? "Archivieren dürfen nur die Verwalter des Topics." : "Topics lassen sich nur in der Web-Oberfläche archivieren.");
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

/** Topic anlegen: Web-Sitzung als Projekt-Manager oder Key nach der engen Ausnahme (rules.ts, canCreateTopic). */
export async function requireTopicCreator(actor: Actor, projectId: string): Promise<ProjectView> {
  const view = await requireProjectView(actor, projectId);
  if (!canCreateTopic(actor, view.ctx)) throw view.ctx.archived ? new ArchivedProjectError() : new AccessDeniedError();
  return view;
}

/** Topic-Verwaltung (Umbenennen, Mitglieder); `action` wie bei requireProjectManager. */
export async function requireTopicManager(actor: Actor, topicId: string, action: ManageAction = "change"): Promise<{ view: ProjectView; topic: Topic }> {
  const { view, topic } = await requireVisibleTopic(actor, topicId);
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
