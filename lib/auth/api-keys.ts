/**
 * API-Keys: anlegen, auflisten, bearbeiten, widerrufen, löschen und — für MCP
 * und Git-HTTP — aus einem vorgelegten Schlüssel einen Akteur machen.
 */
import type { Prisma } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { atLeast, canAdministrate, effectiveProjectRole, effectiveTopicRole, listVisibleProjects, loadProjectContext } from "@/lib/access";
import type { Actor, KeyScope } from "@/lib/access/types";
import { audit } from "@/lib/audit";
import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

import { generateKey, keyMatches, keyPrefixOf, keyUsable } from "./api-key-format";

export const apiKeyScopeInput = z.union([
  z.object({ projectId: z.string().min(1), access: z.enum(["READ", "WRITE"]) }),
  z.object({ topicId: z.string().min(1), access: z.enum(["READ", "WRITE"]) }),
]);

export const transferAccessInput = z.enum(["NONE", "SEND", "READ_SEND"]);

/** Ein Key ohne Scope und ohne Transfer-Recht taugt zu nichts — weder beim Anlegen noch nach dem Bearbeiten. */
const EMPTY_KEY_MESSAGE = "Mindestens ein Projekt oder Topic wählen oder das Transfer-Recht vergeben.";

export const createApiKeyInput = z
  .object({
    name: z.string().trim().min(1, "Name fehlt.").max(100),
    /** null = läuft nicht ab. */
    expiresAt: z.date().nullable(),
    scopes: z.array(apiKeyScopeInput).max(200),
    /** Recht an der Transfer-Ablage, unabhängig von den Scopes (Standard: aus). */
    transferAccess: transferAccessInput.default("NONE"),
    /** Darf per MCP Topics anlegen (enge Ausnahme von Regel 5, Standard: aus). */
    topicCreate: z.boolean().default(false),
    /** Darf per MCP in Repos committen (enge Ausnahme von Regel 5, 5b; Standard: aus). */
    repoWrite: z.boolean().default(false),
    /** Darf per MCP Dateien von öffentlichen Adressen laden lassen (Regel 5c; Standard: aus). */
    fileFromUrl: z.boolean().default(false),
  })
  .refine((v) => v.scopes.length > 0 || v.transferAccess !== "NONE", {
    message: EMPTY_KEY_MESSAGE,
    path: ["scopes"],
  });

export type CreateApiKeyInput = z.input<typeof createApiKeyInput>;

/** Nur über eine Web-Sitzung (Keys verwalten ist Verwaltung, Regel 5). */
function requireSessionActor(actor: Actor): asserts actor is Extract<Actor, { kind: "session" }> {
  if (actor.kind !== "session") throw new AccessDeniedError("API-Keys lassen sich nur in der Web-Oberfläche verwalten.");
}

/**
 * Prüft gewünschte Scopes gegen die eigenen Rechte des Nutzers und
 * entfernt doppelte Ziele (DB: je Key und Ziel höchstens ein Scope; das
 * erste gewinnt). Erlaubt sind nur Projekte/Topics, die der Nutzer selbst
 * mindestens lesen darf — sonst NotFoundError (keine Auskunft über
 * Existenz). Gilt gleichermaßen für Anlegen und Bearbeiten.
 */
async function resolveScopes(actor: Actor, wanted: ReadonlyArray<z.infer<typeof apiKeyScopeInput>>): Promise<KeyScope[]> {
  const scopes: KeyScope[] = [];
  const seen = new Set<string>();
  for (const s of wanted) {
    const target = "projectId" in s ? `p:${s.projectId}` : `t:${s.topicId}`;
    if (seen.has(target)) continue;
    seen.add(target);
    if ("projectId" in s) {
      const loaded = await loadProjectContext(actor, s.projectId);
      if (!loaded || !atLeast(effectiveProjectRole(actor, loaded.ctx), "VIEWER")) throw new NotFoundError("Projekt nicht gefunden.");
      scopes.push({ projectId: s.projectId, access: s.access });
    } else {
      const topic = await prisma.topic.findUnique({ where: { id: s.topicId }, select: { projectId: true } });
      const loaded = topic ? await loadProjectContext(actor, topic.projectId) : null;
      if (!loaded || !atLeast(effectiveTopicRole(actor, loaded.ctx, s.topicId), "VIEWER")) throw new NotFoundError("Topic nicht gefunden.");
      scopes.push({ topicId: s.topicId, access: s.access });
    }
  }
  return scopes;
}

function scopeRows(scopes: readonly KeyScope[]) {
  return scopes.map((s) => ({ projectId: s.projectId ?? null, topicId: s.topicId ?? null, access: s.access }));
}

/**
 * Legt einen Key an. Scopes sind nur für Projekte/Topics erlaubt, die der
 * Nutzer selbst mindestens lesen darf. Liefert den Klartext genau einmal.
 */
export async function createApiKey(actor: Actor, raw: CreateApiKeyInput): Promise<{ id: string; secret: string; prefix: string }> {
  requireSessionActor(actor);
  const input = createApiKeyInput.parse(raw);
  if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) throw new ValidationError("Ablaufdatum liegt in der Vergangenheit.");

  const scopes = await resolveScopes(actor, input.scopes);

  const key = generateKey();
  const created = await prisma.$transaction(async (tx) => {
    const row = await tx.apiKey.create({
      data: {
        userId: actor.userId,
        name: input.name,
        prefix: key.prefix,
        hash: key.hash,
        expiresAt: input.expiresAt,
        transferAccess: input.transferAccess,
        topicCreate: input.topicCreate,
        repoWrite: input.repoWrite,
        fileFromUrl: input.fileFromUrl,
        scopes: { create: scopeRows(scopes) },
      },
    });
    await audit(
      {
        actor,
        action: "apikey.create",
        entityType: "ApiKey",
        entityId: row.id,
        details: { name: input.name, prefix: key.prefix, scopes, transferAccess: input.transferAccess, topicCreate: input.topicCreate, repoWrite: input.repoWrite, fileFromUrl: input.fileFromUrl },
      },
      tx,
    );
    return row;
  });
  return { id: created.id, secret: key.secret, prefix: key.prefix };
}

const KEY_SELECT = {
  id: true,
  name: true,
  prefix: true,
  expiresAt: true,
  lastUsedAt: true,
  revokedAt: true,
  createdAt: true,
  transferAccess: true,
  topicCreate: true,
  repoWrite: true,
  fileFromUrl: true,
  scopes: {
    orderBy: { id: "asc" },
    select: {
      access: true,
      project: { select: { id: true, name: true } },
      topic: { select: { id: true, name: true, project: { select: { name: true } } } },
    },
  },
} satisfies Prisma.ApiKeySelect;

type KeyRow = Prisma.ApiKeyGetPayload<{ select: typeof KEY_SELECT }>;

/** Ein Key zur Anzeige; `available` = der Nutzer darf das Ziel des Scopes (noch) lesen. */
export type ApiKeyView = Omit<KeyRow, "scopes"> & {
  scopes: Array<KeyRow["scopes"][number] & { available: boolean }>;
};

/**
 * Markiert Scopes, deren Ziel der Nutzer inzwischen nicht mehr lesen darf
 * (Recht entzogen). Sie sind wirkungslos — wirksam ist das Minimum aus
 * Nutzerrecht und Scope —, sollen aber sichtbar sein und beim Bearbeiten
 * entfallen. Dieselbe Regel wie resolveScopes, nur als Ja/Nein.
 */
async function withAvailability(actor: Actor, rows: KeyRow[]): Promise<ApiKeyView[]> {
  if (rows.length === 0) return [];
  const views = await listVisibleProjects(actor);
  const readableProjects = new Set(views.filter((v) => atLeast(v.role, "VIEWER")).map((v) => v.project.id));
  const readableTopics = new Set(views.flatMap((v) => v.topics.map((t) => t.id)));
  return rows.map((k) => ({
    ...k,
    scopes: k.scopes.map((s) => ({
      ...s,
      available: s.project ? readableProjects.has(s.project.id) : s.topic ? readableTopics.has(s.topic.id) : false,
    })),
  }));
}

/** Keys des Nutzers samt Scopes (ohne Hash). */
export async function listApiKeys(actor: Actor): Promise<ApiKeyView[]> {
  requireSessionActor(actor);
  const rows = await prisma.apiKey.findMany({ where: { userId: actor.userId }, orderBy: { createdAt: "desc" }, select: KEY_SELECT });
  return withAvailability(actor, rows);
}

/** Ein eigener Key (für die Bearbeiten-Seite). Fremde und unbekannte Keys: NotFoundError. */
export async function getApiKey(actor: Actor, keyId: string): Promise<ApiKeyView> {
  requireSessionActor(actor);
  const row = await prisma.apiKey.findFirst({ where: { id: keyId, userId: actor.userId }, select: KEY_SELECT });
  if (!row) throw new NotFoundError("Key nicht gefunden.");
  return (await withAvailability(actor, [row]))[0];
}

export type OwnKeyInfo = ApiKeyView & { user: { name: string | null; email: string; role: string } };

/**
 * Auskunft über den Key, mit dem ein API-Key-Akteur gerade handelt (MCP
 * `get_key_info`): bei jedem Aufruf frisch aus der Datenbank — ein in der
 * Web-Oberfläche geänderter Name gilt also sofort. Nur der EIGENE Key
 * (`actor.apiKeyId`), nie Hash oder Klartext. Web-Sitzung: nicht anwendbar.
 */
export async function getOwnApiKeyInfo(actor: Actor): Promise<OwnKeyInfo> {
  if (actor.kind !== "apiKey") throw new ValidationError("Nur mit einem API-Key abrufbar.");
  const row = await prisma.apiKey.findFirst({
    where: { id: actor.apiKeyId, userId: actor.userId },
    select: { ...KEY_SELECT, user: { select: { name: true, email: true, role: true } } },
  });
  if (!row) throw new NotFoundError("Key nicht gefunden.");
  const { user, ...key } = row;
  const [view] = await withAvailability(actor, [key]);
  return { ...view, user };
}

export const updateApiKeyInput = z.object({
  name: z.string().trim().min(1, "Name fehlt.").max(100).optional(),
  /** undefined = unverändert, null = läuft nicht ab. */
  expiresAt: z.date().nullable().optional(),
  /** Ersetzt die Scopes als Ganzes; undefined = unverändert. */
  scopes: z.array(apiKeyScopeInput).max(200).optional(),
  transferAccess: transferAccessInput.optional(),
  topicCreate: z.boolean().optional(),
  repoWrite: z.boolean().optional(),
  fileFromUrl: z.boolean().optional(),
});

export type UpdateApiKeyInput = z.input<typeof updateApiKeyInput>;

type KeySnapshot = {
  name: string;
  expiresAt: string | null;
  transferAccess: string;
  topicCreate: boolean;
  repoWrite: boolean;
  fileFromUrl: boolean;
  scopes: Array<{ projectId?: string; topicId?: string; access: string }>;
};

function scopeKey(s: { projectId?: string | null; topicId?: string | null; access: string }): string {
  return s.projectId ? `p:${s.projectId}:${s.access}` : `t:${s.topicId}:${s.access}`;
}

function sameSnapshot(a: KeySnapshot, b: KeySnapshot): boolean {
  const scopes = (x: KeySnapshot) => x.scopes.map(scopeKey).sort().join("|");
  return a.name === b.name && a.expiresAt === b.expiresAt && a.transferAccess === b.transferAccess && a.topicCreate === b.topicCreate && a.repoWrite === b.repoWrite && a.fileFromUrl === b.fileFromUrl && scopes(a) === scopes(b);
}

/**
 * Ändert Name, Ablauf, Scopes, Transfer-Recht, Topic-, Repo- und Adress-Schalter eines eigenen Keys. Das
 * Geheimnis (Präfix, Hash) bleibt gleich; Programme mit dem Key merken die
 * Änderung beim nächsten Aufruf (actorFromApiKey liest bei jedem Aufruf neu).
 *
 * - Nur der Besitzer, nur über eine Web-Sitzung, nur nicht widerrufene Keys.
 * - Scopes werden als Ganzes ersetzt — mit derselben Prüfung wie beim Anlegen.
 *   Scopes auf Ziele ohne Leserecht des Nutzers lassen sich deshalb nicht neu
 *   setzen; wer die Scopes ersetzt, verliert sie (gewollt).
 * - Wie beim Anlegen: mindestens ein Scope oder ein Transfer-Recht.
 * - Ein neues Ablaufdatum darf einen abgelaufenen Key wieder aktivieren
 *   (im Audit als `reactivated` vermerkt); vergangene Daten werden abgelehnt.
 */
export async function updateApiKey(actor: Actor, keyId: string, raw: UpdateApiKeyInput): Promise<{ changed: boolean }> {
  requireSessionActor(actor);
  const input = updateApiKeyInput.parse(raw);
  const now = new Date();
  const key = await prisma.apiKey.findUnique({ where: { id: keyId }, include: { scopes: { orderBy: { id: "asc" } } } });
  if (!key || key.userId !== actor.userId) throw new NotFoundError("Key nicht gefunden.");
  if (key.revokedAt) throw new ValidationError("Ein widerrufener Key lässt sich nicht mehr bearbeiten.");
  if (input.expiresAt && input.expiresAt.getTime() <= now.getTime()) throw new ValidationError("Ablaufdatum liegt in der Vergangenheit.");

  const scopes = input.scopes ? await resolveScopes(actor, input.scopes) : null;

  const before: KeySnapshot = {
    name: key.name,
    expiresAt: key.expiresAt?.toISOString() ?? null,
    transferAccess: key.transferAccess,
    topicCreate: key.topicCreate,
    repoWrite: key.repoWrite,
    fileFromUrl: key.fileFromUrl,
    scopes: key.scopes.map((s) => (s.projectId ? { projectId: s.projectId, access: s.access } : { topicId: s.topicId ?? undefined, access: s.access })),
  };
  const expiresAt = input.expiresAt === undefined ? key.expiresAt : input.expiresAt;
  const after: KeySnapshot = {
    name: input.name ?? key.name,
    expiresAt: expiresAt?.toISOString() ?? null,
    transferAccess: input.transferAccess ?? key.transferAccess,
    topicCreate: input.topicCreate ?? key.topicCreate,
    repoWrite: input.repoWrite ?? key.repoWrite,
    fileFromUrl: input.fileFromUrl ?? key.fileFromUrl,
    scopes: scopes ? scopes.map((s) => (s.projectId ? { projectId: s.projectId, access: s.access } : { topicId: s.topicId, access: s.access })) : before.scopes,
  };
  if (after.scopes.length === 0 && after.transferAccess === "NONE") throw new ValidationError(EMPTY_KEY_MESSAGE);
  if (sameSnapshot(before, after)) return { changed: false };

  const wasExpired = Boolean(key.expiresAt && key.expiresAt.getTime() <= now.getTime());
  const reactivated = wasExpired && (expiresAt === null || expiresAt.getTime() > now.getTime());

  await prisma.$transaction(async (tx) => {
    // Bedingt auf „nicht widerrufen“: ein gleichzeitiger Widerruf gewinnt.
    const updated = await tx.apiKey.updateMany({
      where: { id: keyId, userId: actor.userId, revokedAt: null },
      data: { name: after.name, expiresAt, transferAccess: input.transferAccess ?? key.transferAccess, topicCreate: after.topicCreate, repoWrite: after.repoWrite, fileFromUrl: after.fileFromUrl },
    });
    if (updated.count !== 1) throw new ValidationError("Ein widerrufener Key lässt sich nicht mehr bearbeiten.");
    if (scopes) {
      await tx.apiKeyScope.deleteMany({ where: { apiKeyId: keyId } });
      if (scopes.length > 0) await tx.apiKeyScope.createMany({ data: scopeRows(scopes).map((r) => ({ ...r, apiKeyId: keyId })) });
    }
    await audit(
      { actor, action: "apikey.update", entityType: "ApiKey", entityId: keyId, details: { prefix: key.prefix, before, after, reactivated } },
      tx,
    );
  });
  return { changed: true };
}

/** Widerruft einen eigenen Key (Admins auch fremde). */
export async function revokeApiKey(actor: Actor, keyId: string): Promise<void> {
  requireSessionActor(actor);
  const key = await prisma.apiKey.findUnique({ where: { id: keyId }, select: { userId: true, revokedAt: true } });
  if (!key || (key.userId !== actor.userId && !canAdministrate(actor))) throw new NotFoundError("Key nicht gefunden.");
  if (key.revokedAt) return;
  await prisma.$transaction(async (tx) => {
    await tx.apiKey.update({ where: { id: keyId }, data: { revokedAt: new Date() } });
    await audit({ actor, action: "apikey.revoke", entityType: "ApiKey", entityId: keyId }, tx);
  });
}

const DELETE_SELECT = { id: true, name: true, prefix: true, expiresAt: true, revokedAt: true } satisfies Prisma.ApiKeySelect;

/** Widerrufen oder abgelaufen — das Gegenstück zu `keyUsable` als Bedingung für die Datenbank. */
function inactiveWhere(now: Date): Prisma.ApiKeyWhereInput {
  return { OR: [{ revokedAt: { not: null } }, { expiresAt: { lte: now } }] };
}

/**
 * Löscht den Key nur, wenn er im Augenblick des Löschens inaktiv ist: Die
 * Bedingung steht im DELETE selbst, sonst verschwände ein Key, den
 * `updateApiKey` gleichzeitig mit neuer Laufzeit wieder aktiviert hat.
 * Scopes und Upload-Tickets fallen mit; Audit-Einträge des Keys bleiben
 * (ohne Verweis), deshalb nennt der Eintrag hier Name und Präfix.
 */
async function deleteIfInactive(
  tx: Prisma.TransactionClient,
  actor: Actor,
  key: Prisma.ApiKeyGetPayload<{ select: typeof DELETE_SELECT }>,
  now: Date,
): Promise<boolean> {
  const { count } = await tx.apiKey.deleteMany({ where: { id: key.id, userId: actor.userId, ...inactiveWhere(now) } });
  if (count === 0) return false;
  await audit(
    {
      actor,
      action: "apikey.delete",
      entityType: "ApiKey",
      entityId: key.id,
      details: { name: key.name, prefix: key.prefix, expiresAt: key.expiresAt?.toISOString() ?? null, revokedAt: key.revokedAt?.toISOString() ?? null },
    },
    tx,
  );
  return true;
}

/**
 * Löscht einen eigenen, inaktiven Key endgültig. Fremde Keys (auch für
 * Admins) und unbekannte: NotFoundError; aktive müssen erst widerrufen werden.
 */
export async function deleteApiKey(actor: Actor, keyId: string): Promise<void> {
  requireSessionActor(actor);
  await prisma.$transaction(async (tx) => {
    const key = await tx.apiKey.findFirst({ where: { id: keyId, userId: actor.userId }, select: DELETE_SELECT });
    if (!key) throw new NotFoundError("Key nicht gefunden.");
    if (!(await deleteIfInactive(tx, actor, key, new Date()))) {
      throw new ValidationError("Ein aktiver Key lässt sich nicht löschen — bitte erst widerrufen.");
    }
  });
}

/**
 * Löscht von den genannten Keys die eigenen, die (noch) inaktiv sind.
 * Aktive, fremde und unbekannte bleiben unberührt und sind kein Fehler: Die
 * Liste kann seit dem Laden der Seite veraltet sein. Liefert die Anzahl.
 */
export async function deleteInactiveApiKeys(actor: Actor, keyIds: readonly string[]): Promise<number> {
  requireSessionActor(actor);
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const keys = await tx.apiKey.findMany({
      where: { id: { in: [...keyIds] }, userId: actor.userId, ...inactiveWhere(now) },
      orderBy: { id: "asc" },
      select: DELETE_SELECT,
    });
    let deleted = 0;
    for (const key of keys) if (await deleteIfInactive(tx, actor, key, now)) deleted++;
    return deleted;
  });
}

/** `lastUsedAt` höchstens einmal pro Minute schreiben — spart Schreiblast bei MCP-Serien. */
const LAST_USED_GRANULARITY_MS = 60_000;

/**
 * Akteur aus einem vorgelegten Schlüssel (Bearer-Token bei MCP, Passwort bei
 * Git-HTTP). null bei unbekanntem, falschem, abgelaufenem oder widerrufenem
 * Key und bei gesperrtem Nutzer. Ein Key ohne Scope liefert einen Akteur
 * ohne Rechte (lib/access lässt ihn nirgends hinein).
 */
export async function actorFromApiKey(token: string | null | undefined, now = new Date()): Promise<Actor | null> {
  if (!token) return null;
  const prefix = keyPrefixOf(token);
  if (!prefix) return null;
  const key = await prisma.apiKey.findUnique({ where: { prefix }, include: KEY_ACTOR_INCLUDE });
  if (!key || !keyMatches(token, key.hash)) return null;
  return keyRowToActor(key, now);
}

const KEY_ACTOR_INCLUDE = { scopes: true, user: { select: { id: true, role: true, status: true } } } satisfies Prisma.ApiKeyInclude;

type KeyActorRow = Prisma.ApiKeyGetPayload<{ include: typeof KEY_ACTOR_INCLUDE }>;

/** Gemeinsamer Rest beider Wege: Ablauf, Widerruf, Sperre, `lastUsedAt`, Scopes. */
async function keyRowToActor(key: KeyActorRow, now: Date): Promise<Actor | null> {
  if (!keyUsable(key, now)) return null;
  if (key.user.status === "BLOCKED") return null;

  if (!key.lastUsedAt || now.getTime() - key.lastUsedAt.getTime() > LAST_USED_GRANULARITY_MS) {
    await prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: now } }).catch(() => undefined);
  }

  const scopes: KeyScope[] = key.scopes.flatMap((s): KeyScope[] => {
    if (s.projectId) return [{ projectId: s.projectId, access: s.access }];
    if (s.topicId) return [{ topicId: s.topicId, access: s.access }];
    return [];
  });
  return {
    kind: "apiKey",
    userId: key.user.id,
    userRole: key.user.role,
    apiKeyId: key.id,
    scopes,
    transfer: key.transferAccess,
    topicCreate: key.topicCreate,
    repoWrite: key.repoWrite,
    fileFromUrl: key.fileFromUrl,
  };
}

/**
 * Akteur zu einer Key-Id, OHNE vorgelegtes Geheimnis — nur für Wege, auf
 * denen ein anderes, an genau diesen Key gebundenes Geheimnis schon geprüft
 * wurde (Upload-Ticket, lib/content/upload-tickets.ts). Dieselben Prüfungen
 * wie `actorFromApiKey` (Ablauf, Widerruf, Sperre) und frisch gelesene
 * Scopes: Ein Ticket trägt nie mehr Rechte als der Key JETZT hat.
 */
export async function actorFromApiKeyId(keyId: string, now = new Date()): Promise<Actor | null> {
  const key = await prisma.apiKey.findUnique({ where: { id: keyId }, include: KEY_ACTOR_INCLUDE });
  if (!key) return null;
  return keyRowToActor(key, now);
}

/** Liest den Key aus `Authorization: Bearer <key>`. */
export function bearerToken(header: string | null | undefined): string | null {
  if (!header) return null;
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return m ? m[1] : null;
}
