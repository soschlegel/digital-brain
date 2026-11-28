/**
 * API-Keys: anlegen, auflisten, widerrufen und — für MCP und Git-HTTP —
 * aus einem vorgelegten Schlüssel einen Akteur machen.
 */
import { z } from "zod";

import { atLeast, canAdministrate, effectiveProjectRole, effectiveTopicRole, loadProjectContext } from "@/lib/access";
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

export const createApiKeyInput = z
  .object({
    name: z.string().trim().min(1, "Name fehlt.").max(100),
    /** null = läuft nicht ab. */
    expiresAt: z.date().nullable(),
    scopes: z.array(apiKeyScopeInput).max(200),
    /** Recht an der Transfer-Ablage, unabhängig von den Scopes (Standard: aus). */
    transferAccess: transferAccessInput.default("NONE"),
  })
  .refine((v) => v.scopes.length > 0 || v.transferAccess !== "NONE", {
    message: "Mindestens ein Projekt oder Topic wählen oder das Transfer-Recht vergeben.",
    path: ["scopes"],
  });

export type CreateApiKeyInput = z.input<typeof createApiKeyInput>;

/** Nur über eine Web-Sitzung (Keys verwalten ist Verwaltung, Regel 5). */
function requireSessionActor(actor: Actor): asserts actor is Extract<Actor, { kind: "session" }> {
  if (actor.kind !== "session") throw new AccessDeniedError("API-Keys lassen sich nur in der Web-Oberfläche verwalten.");
}

/**
 * Legt einen Key an. Scopes sind nur für Projekte/Topics erlaubt, die der
 * Nutzer selbst mindestens lesen darf. Liefert den Klartext genau einmal.
 */
export async function createApiKey(actor: Actor, raw: CreateApiKeyInput): Promise<{ id: string; secret: string; prefix: string }> {
  requireSessionActor(actor);
  const input = createApiKeyInput.parse(raw);
  if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) throw new ValidationError("Ablaufdatum liegt in der Vergangenheit.");

  const scopes: KeyScope[] = [];
  const seen = new Set<string>();
  for (const s of input.scopes) {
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
        scopes: { create: scopes.map((s) => ({ projectId: s.projectId ?? null, topicId: s.topicId ?? null, access: s.access })) },
      },
    });
    await audit(
      { actor, action: "apikey.create", entityType: "ApiKey", entityId: row.id, details: { name: input.name, prefix: key.prefix, scopes, transferAccess: input.transferAccess } },
      tx,
    );
    return row;
  });
  return { id: created.id, secret: key.secret, prefix: key.prefix };
}

/** Keys des Nutzers samt Scopes (ohne Hash). */
export async function listApiKeys(actor: Actor) {
  requireSessionActor(actor);
  return prisma.apiKey.findMany({
    where: { userId: actor.userId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      prefix: true,
      expiresAt: true,
      lastUsedAt: true,
      revokedAt: true,
      createdAt: true,
      transferAccess: true,
      scopes: {
        select: {
          access: true,
          project: { select: { id: true, name: true } },
          topic: { select: { id: true, name: true, project: { select: { name: true } } } },
        },
      },
    },
  });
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
  const key = await prisma.apiKey.findUnique({
    where: { prefix },
    include: { scopes: true, user: { select: { id: true, role: true, status: true } } },
  });
  if (!key || !keyMatches(token, key.hash) || !keyUsable(key, now)) return null;
  if (key.user.status === "BLOCKED") return null;

  if (!key.lastUsedAt || now.getTime() - key.lastUsedAt.getTime() > LAST_USED_GRANULARITY_MS) {
    await prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: now } }).catch(() => undefined);
  }

  const scopes: KeyScope[] = key.scopes.flatMap((s): KeyScope[] => {
    if (s.projectId) return [{ projectId: s.projectId, access: s.access }];
    if (s.topicId) return [{ topicId: s.topicId, access: s.access }];
    return [];
  });
  return { kind: "apiKey", userId: key.user.id, userRole: key.user.role, apiKeyId: key.id, scopes, transfer: key.transferAccess };
}

/** Liest den Key aus `Authorization: Bearer <key>`. */
export function bearerToken(header: string | null | undefined): string | null {
  if (!header) return null;
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return m ? m[1] : null;
}
