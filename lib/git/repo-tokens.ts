/**
 * Zugriffstokens je Repo — Git über HTTPS an GENAU einem Repo, ohne einen
 * API-Key herzugeben, der auch MCP darf (z. B. für eine Cloud-Sitzung eines
 * KI-Assistenten). Rechte: lib/access, Regel 9.
 *
 * - Token `dbr_…` (lib/auth/repo-token-format.ts). Gespeichert wird nur der
 *   SHA-256; Klartext nur in der Antwort von `createRepoToken`, nie in
 *   Datenbank, Log oder AuditLog.
 * - Anlegen, Widerrufen und Löschen nur mit Web-Sitzung. Lese-Token ab VIEWER,
 *   Schreib-Token ab EDITOR am Ort des Repos, Spiegel nur Lese-Tokens.
 *   Ablauf Pflicht (1, 7, 30, 90, 365 Tage), höchstens 20 aktive Tokens je
 *   Person und Repo.
 * - Sehen, Widerrufen und Löschen: eigene Tokens immer (solange man das Repo
 *   lesen darf), alle Tokens des Repos, wer den Ort verwaltet (MANAGER).
 *   Widerrufen lässt den Eintrag sichtbar, Löschen entfernt ihn sofort.
 * - `actorFromRepoToken` macht aus einem vorgelegten Token den Akteur für
 *   lib/git/http.ts — bei jedem Aufruf frisch (Widerruf, Ablauf, Sperre
 *   wirken sofort); die Rolle prüft lib/access bei jedem Aufruf neu.
 * - Aufräumen: seit über 30 Tagen abgelaufene oder widerrufene Tokens
 *   entfernt der Wartungslauf (`purgeRepoTokens`).
 */
import { z } from "zod";

import { filterManageableRepoTokens, repoTokenAccess, requireRepoTokenCreator, type GitRepoRef, type RepoTokenActor } from "@/lib/access";
import type { Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import {
  generateRepoToken,
  hashRepoToken,
  isRepoTokenFormat,
  REPO_TOKEN_DAYS,
  REPO_TOKEN_DEFAULT_DAYS,
  REPO_TOKEN_MAX_ACTIVE,
  repoTokenState,
  type RepoTokenState,
} from "@/lib/auth/repo-token-format";
import { NotFoundError, ValidationError } from "@/lib/errors";
import type { ScopeAccess } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";

const DAY_MS = 86_400_000;

/** `lastUsedAt` höchstens einmal je Minute schreiben — ein clone besteht aus mehreren Aufrufen. */
const LAST_USED_GRANULARITY_MS = 60_000;

/** Abgelaufene bzw. widerrufene Tokens bleiben so lange sichtbar, dann räumt der Wartungslauf sie weg. */
export const REPO_TOKEN_PURGE_AFTER_MS = 30 * DAY_MS;

const id = z.string().min(1).max(100);

export const createRepoTokenInput = z.object({
  name: z.string().trim().min(1, "Name fehlt.").max(100, "Name ist zu lang (höchstens 100 Zeichen)."),
  access: z.enum(["READ", "WRITE"]),
  days: z
    .number()
    .int()
    .refine((d) => (REPO_TOKEN_DAYS as readonly number[]).includes(d), "Gültigkeit: 1, 7, 30, 90 oder 365 Tage.")
    .default(REPO_TOKEN_DEFAULT_DAYS),
});
export type CreateRepoTokenInput = z.input<typeof createRepoTokenInput>;

async function loadRepo(repoId: string): Promise<GitRepoRef & { name: string }> {
  const repo = await prisma.repo.findUnique({ where: { id: id.parse(repoId) }, select: { id: true, projectId: true, topicId: true, kind: true, name: true } });
  if (!repo) throw new NotFoundError("Repo nicht gefunden.");
  return repo;
}

export type CreatedRepoToken = {
  id: string;
  /** Klartext — nur hier, genau einmal. */
  secret: string;
  prefix: string;
  name: string;
  access: ScopeAccess;
  expiresAt: Date;
};

/** Legt ein Token an (nur Web-Sitzung). Liefert den Klartext genau einmal. */
export async function createRepoToken(actor: Actor, repoId: string, raw: CreateRepoTokenInput, now = new Date()): Promise<CreatedRepoToken> {
  const input = createRepoTokenInput.parse(raw);
  const repo = await loadRepo(repoId);
  await requireRepoTokenCreator(actor, repo, input.access);

  const token = generateRepoToken();
  const expiresAt = new Date(now.getTime() + input.days * DAY_MS);
  const row = await prisma.$transaction(async (tx) => {
    const active = await tx.repoToken.count({ where: { repoId: repo.id, userId: actor.userId, revokedAt: null, expiresAt: { gt: now } } });
    if (active >= REPO_TOKEN_MAX_ACTIVE) {
      throw new ValidationError(`Höchstens ${REPO_TOKEN_MAX_ACTIVE} aktive Tokens je Person und Repo — bitte zuerst ein altes widerrufen.`);
    }
    const created = await tx.repoToken.create({
      data: { repoId: repo.id, userId: actor.userId, name: input.name, tokenHash: token.hash, prefix: token.prefix, access: input.access, expiresAt },
    });
    await audit(
      {
        actor,
        action: "repo_token.create",
        entityType: "RepoToken",
        entityId: created.id,
        projectId: repo.projectId,
        topicId: repo.topicId,
        details: { repoId: repo.id, name: input.name, prefix: token.prefix, access: input.access, expiresAt: expiresAt.toISOString() },
      },
      tx,
    );
    return created;
  });
  return { id: row.id, secret: token.secret, prefix: token.prefix, name: row.name, access: row.access, expiresAt };
}

export type RepoTokenView = {
  id: string;
  name: string;
  prefix: string;
  access: ScopeAccess;
  expiresAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
  state: RepoTokenState;
  /** Eigenes Token des Betrachters. */
  own: boolean;
  /** Ersteller — nur bei fremden Tokens (Verwalter-Sicht). */
  creator: { name: string | null; email: string } | null;
};

export type RepoTokenList = {
  tokens: RepoTokenView[];
  canCreateRead: boolean;
  canCreateWrite: boolean;
  /** Sieht alle Tokens des Repos (Verwalter); sonst nur die eigenen. */
  canManageAll: boolean;
};

/** Tokens eines Repos, die der Akteur sehen darf (eigene bzw. als Verwalter alle) — nie Hash oder Klartext. */
export async function listRepoTokens(actor: Actor, repoId: string, now = new Date()): Promise<RepoTokenList> {
  const repo = await loadRepo(repoId);
  const access = await repoTokenAccess(actor, repo);
  const rows = await prisma.repoToken.findMany({
    where: access.canManageAll ? { repoId: repo.id } : { repoId: repo.id, userId: actor.userId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      userId: true,
      name: true,
      prefix: true,
      access: true,
      expiresAt: true,
      revokedAt: true,
      lastUsedAt: true,
      createdAt: true,
      user: { select: { name: true, email: true } },
    },
  });
  const visible = filterManageableRepoTokens(actor, access, repo, rows);
  return {
    tokens: visible.map(({ userId, user, ...t }) => ({
      ...t,
      state: repoTokenState(t, now),
      own: userId === actor.userId,
      creator: userId === actor.userId ? null : { name: user.name, email: user.email },
    })),
    canCreateRead: access.canCreateRead,
    canCreateWrite: access.canCreateWrite,
    canManageAll: access.canManageAll,
  };
}

/**
 * Token laden, das der Akteur verwalten (widerrufen, löschen) darf — Rechte
 * allein über lib/access (`repoTokenAccess`, `canManageRepoToken`). Sonst —
 * auch bei unbekannter Id — NotFoundError ohne Auskunft über Existenz;
 * API-Key- und Token-Akteure scheitern mit AccessDeniedError.
 */
async function loadManageableToken(actor: Actor, tokenId: string) {
  const token = await prisma.repoToken.findUnique({
    where: { id: id.parse(tokenId) },
    select: { id: true, repoId: true, userId: true, name: true, prefix: true, revokedAt: true, expiresAt: true },
  });
  if (!token) throw new NotFoundError("Token nicht gefunden.");
  const repo = await loadRepo(token.repoId);
  let access;
  try {
    access = await repoTokenAccess(actor, repo);
  } catch (err) {
    if (err instanceof NotFoundError) throw new NotFoundError("Token nicht gefunden.");
    throw err;
  }
  if (filterManageableRepoTokens(actor, access, repo, [token]).length === 0) throw new NotFoundError("Token nicht gefunden.");
  return { token, repo };
}

/**
 * Widerruft ein Token (nur Web-Sitzung): eigenes oder als Verwalter des Orts.
 * Sonst — auch bei unbekannter Id — NotFoundError, ohne Auskunft über
 * Existenz. Ein schon widerrufenes Token bleibt still unverändert.
 */
export async function revokeRepoToken(actor: Actor, tokenId: string, now = new Date()): Promise<void> {
  const { token, repo } = await loadManageableToken(actor, tokenId);
  if (token.revokedAt) return;
  await prisma.$transaction(async (tx) => {
    const updated = await tx.repoToken.updateMany({ where: { id: token.id, revokedAt: null }, data: { revokedAt: now } });
    if (updated.count !== 1) return;
    await audit(
      {
        actor,
        action: "repo_token.revoke",
        entityType: "RepoToken",
        entityId: token.id,
        projectId: repo.projectId,
        topicId: repo.topicId,
        details: { repoId: repo.id, name: token.name, prefix: token.prefix, ...(token.userId !== actor.userId ? { ownerId: token.userId } : {}) },
      },
      tx,
    );
  });
}

/**
 * Löscht ein Token endgültig (nur Web-Sitzung) — in jedem Zustand. Rechte wie
 * beim Widerrufen. Ein aktives Token ist damit sofort ungültig
 * (`actorFromRepoToken` findet die Zeile nicht mehr) und gibt seinen Platz
 * in der Obergrenze frei. Danach bleibt nur der Audit-Eintrag als Spur —
 * ohne Hash oder Klartext.
 */
export async function deleteRepoToken(actor: Actor, tokenId: string, now = new Date()): Promise<void> {
  const { token, repo } = await loadManageableToken(actor, tokenId);
  const state = repoTokenState(token, now);
  await prisma.$transaction(async (tx) => {
    // deleteMany statt delete: läuft parallel ein zweites Löschen, bleibt es still.
    const deleted = await tx.repoToken.deleteMany({ where: { id: token.id } });
    if (deleted.count !== 1) return;
    await audit(
      {
        actor,
        action: "repo_token.delete",
        entityType: "RepoToken",
        entityId: token.id,
        projectId: repo.projectId,
        topicId: repo.topicId,
        details: {
          repoId: repo.id,
          name: token.name,
          prefix: token.prefix,
          state,
          wasActive: state === "active",
          ...(token.userId !== actor.userId ? { ownerId: token.userId } : {}),
        },
      },
      tx,
    );
  });
}

/** Beendet = widerrufen oder abgelaufen — als Datenbankbedingung zum Zeitpunkt `now`. */
function endedWhere(now: Date) {
  return { OR: [{ revokedAt: { not: null } }, { expiresAt: { lte: now } }] };
}

/**
 * Sammel-Löschen: alle beendeten (abgelaufenen oder widerrufenen) Tokens
 * EINES Repos, die der Akteur auch einzeln löschen dürfte (dieselbe
 * Entscheidung je Token über lib/access). Aktive Tokens fasst es nie an —
 * „beendet“ wird hier in der Abfrage geprüft, nicht aus der Oberfläche
 * übernommen; das Löschen wiederholt die Bedingung, damit ein Token, das
 * dazwischen nicht mehr passt, stehen bleibt. Je Token ein Audit-Eintrag wie
 * beim Einzel-Löschen. Liefert die Anzahl.
 */
export async function deleteEndedRepoTokens(actor: Actor, repoId: string, now = new Date()): Promise<number> {
  const repo = await loadRepo(repoId);
  const access = await repoTokenAccess(actor, repo);
  const rows = await prisma.repoToken.findMany({
    where: { repoId: repo.id, ...endedWhere(now), ...(access.canManageAll ? {} : { userId: actor.userId }) },
    select: { id: true, userId: true, name: true, prefix: true, revokedAt: true, expiresAt: true },
  });
  const targets = filterManageableRepoTokens(actor, access, repo, rows);
  if (targets.length === 0) return 0;
  return prisma.$transaction(async (tx) => {
    let count = 0;
    for (const token of targets) {
      const deleted = await tx.repoToken.deleteMany({ where: { id: token.id, repoId: repo.id, ...endedWhere(now) } });
      if (deleted.count !== 1) continue;
      count++;
      await audit(
        {
          actor,
          action: "repo_token.delete",
          entityType: "RepoToken",
          entityId: token.id,
          projectId: repo.projectId,
          topicId: repo.topicId,
          details: {
            repoId: repo.id,
            name: token.name,
            prefix: token.prefix,
            state: repoTokenState(token, now),
            wasActive: false,
            bulk: true,
            ...(token.userId !== actor.userId ? { ownerId: token.userId } : {}),
          },
        },
        tx,
      );
    }
    return count;
  });
}

/**
 * Akteur aus einem vorgelegten Token (Passwort bei Git-HTTP). null bei
 * falschem Format, unbekanntem, abgelaufenem oder widerrufenem Token und bei
 * gesperrter Person. Ob das Token am angefragten Repo etwas darf, entscheidet
 * danach lib/access (Regel 9) — bei jedem Aufruf.
 */
export async function actorFromRepoToken(secret: string | null | undefined, now = new Date()): Promise<RepoTokenActor | null> {
  if (!secret || !isRepoTokenFormat(secret)) return null;
  const row = await prisma.repoToken.findUnique({
    where: { tokenHash: hashRepoToken(secret) },
    include: { user: { select: { id: true, role: true, status: true } } },
  });
  if (!row || repoTokenState(row, now) !== "active") return null;
  if (row.user.status === "BLOCKED") return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > LAST_USED_GRANULARITY_MS) {
    await prisma.repoToken.update({ where: { id: row.id }, data: { lastUsedAt: now } }).catch(() => undefined);
  }
  return {
    kind: "repoToken",
    userId: row.user.id,
    userRole: row.user.role,
    repoTokenId: row.id,
    repoId: row.repoId,
    access: row.access,
    tokenName: row.name,
    tokenPrefix: row.prefix,
  };
}

/** Wartungslauf: Tokens, die seit mehr als 30 Tagen abgelaufen oder widerrufen sind, entfernen. */
export async function purgeRepoTokens(now = new Date(), keepMs = REPO_TOKEN_PURGE_AFTER_MS): Promise<number> {
  const before = new Date(now.getTime() - keepMs);
  const res = await prisma.repoToken.deleteMany({ where: { OR: [{ revokedAt: { lt: before } }, { expiresAt: { lt: before } }] } });
  return res.count;
}
