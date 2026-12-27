/**
 * Öffentliche Teilen-Links (Regel 8, lib/shares).
 */
import type { MemberRole, Prisma, PublicShareKind } from "@/lib/generated/prisma/client";
import { AccessDeniedError, ArchivedEntryError, ArchivedProjectError, NotFoundError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";

import { placeArchived, canManagePublicShare, canSeePublicShareAddress, canSharePublicly, publicShareCreatorEntitled, type PublicShareScope } from "./rules";
import type { Actor, ProjectAccessContext } from "./types";
import type { EntryTarget } from "./content";
import { archivedPlaceError, loadProjectContext, loadReadable, type ContentTarget } from "./context";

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
 * Fachbereich ab), ebenso die Art (`kind`: ein ganzes Topic verlangt mehr).
 */
export async function publicShareAccess(actor: Actor, target: ContentTarget, opts: { enabled: boolean; kind: PublicShareKind }, db: Db = prisma): Promise<PublicShareAccess> {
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
export async function requirePublicShareCreator(actor: Actor, target: EntryTarget, opts: { enabled: boolean; kind: PublicShareKind }): Promise<PublicShareAccess> {
  if (actor.kind !== "session") throw new AccessDeniedError("Öffentliche Links lassen sich nur in der Web-Oberfläche anlegen, nicht mit einem API-Key.");
  // Ausgeschaltet: wie „gibt es nicht“ — die Funktion ist dann unsichtbar.
  if (!opts.enabled) throw new NotFoundError();
  const access = await publicShareAccess(actor, target, opts);
  if (access.archivedError) throw access.archivedError;
  if (target.archivedAt !== null) throw new ArchivedEntryError();
  if (!access.canShare) {
    throw new AccessDeniedError(
      access.isPrivate
        ? "In einem privaten Projekt teilt nur der Eigentümer öffentlich."
        : opts.kind === "TOPIC"
          ? "Ein ganzes Topic teilt öffentlich nur, wer es verwalten darf."
          : "Öffentlich teilen darf, wer hier bearbeiten darf.",
    );
  }
  return access;
}

/** Was zum Verwalten eines Links nötig ist. */
export type ManagedShareRef = { createdById: string; projectId: string; topicId: string | null };

/** Dazu die Art — nötig, wo zählt, ob der Ersteller den Link noch tragen darf (ein Topic verlangt mehr). */
export type CarriedShareRef = ManagedShareRef & { kind: PublicShareKind };

/**
 * Einträge, die ein geteiltes Topic zeigt, als Prisma-Filter für Listen —
 * dieselbe Entscheidung wie `publicShareCovers`: genau dieses Topic, einzeln
 * Archiviertes (nur Notizen und Links kennen das) fehlt. Wirft bei jeder
 * anderen Freigabe: Ein leeres `topicId` träfe sonst alles direkt am Projekt.
 */
export function publicTopicWhere(share: PublicShareScope): { archivable: { projectId: string; topicId: string; archivedAt: null }; plain: { projectId: string; topicId: string } } {
  if (share.kind !== "TOPIC" || !share.topicId || share.topicId !== share.targetId) throw new NotFoundError();
  const plain = { projectId: share.projectId, topicId: share.topicId };
  return { archivable: { ...plain, archivedAt: null }, plain };
}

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
function creatorStillEntitled(creator: ShareCreator | undefined, ctx: ProjectAccessContext | null | undefined, share: Pick<CarriedShareRef, "topicId" | "kind">): boolean {
  if (!creator || !ctx) return false;
  return publicShareCreatorEntitled({ userId: creator.id, userRole: creator.role, blocked: creator.status === "BLOCKED" }, ctx, share.topicId, share.kind);
}

/**
 * Darf der Ersteller den Link beim Abruf noch tragen (Regel 8,
 * `publicShareCreatorEntitled`)? Für den öffentlichen Abruf ohne Akteur
 * (lib/shares/public.ts): bewertet den ERSTELLER mit seinen Rechten jetzt —
 * gelöscht oder gesperrt → nein.
 */
export async function publicShareStillEntitled(share: CarriedShareRef, db: Db = prisma): Promise<boolean> {
  const creator = await db.user.findUnique({ where: { id: share.createdById }, select: SHARE_CREATOR_SELECT });
  if (!creator) return false;
  const loaded = await loadProjectContext(creatorActor(creator), share.projectId, db);
  return creatorStillEntitled(creator, loaded?.ctx, share);
}

/**
 * Sammelprüfung zu `publicShareStillEntitled` für Listen: liefert die Ids der
 * Links, die ihr Ersteller noch tragen darf. Gleiche Entscheidung
 * (`creatorStillEntitled`), aber die Ersteller in einer Abfrage und der
 * Kontext nur einmal je (Ersteller, Projekt) statt je Link.
 */
export async function stillEntitledPublicShareIds<T extends CarriedShareRef & { id: string }>(shares: T[], db: Db = prisma): Promise<Set<string>> {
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
    if (creatorStillEntitled(creators.get(s.createdById), contexts.get(`${s.createdById}|${s.projectId}`), s)) ok.add(s.id);
  }
  return ok;
}
