import type { Prisma } from "@/lib/generated/prisma/client";

import type { Actor } from "@/lib/access/types";
import { prisma, type Db } from "@/lib/prisma";

export type AuditInput = {
  /** Handelnder Akteur; null = System (Worker, Containerstart). */
  actor: Actor | null;
  /** Punktiert, z. B. "project.create", "member.update", "apikey.revoke". */
  action: string;
  entityType: string;
  entityId: string;
  projectId?: string | null;
  topicId?: string | null;
  details?: Prisma.InputJsonValue;
};

export function auditData(input: AuditInput): Prisma.AuditLogUncheckedCreateInput {
  const a = input.actor;
  return {
    userId: a?.userId ?? null,
    apiKeyId: a?.kind === "apiKey" ? a.apiKeyId : null,
    channel: a === null ? "SYSTEM" : a.kind === "apiKey" ? "API_KEY" : a.kind === "repoToken" ? "REPO_TOKEN" : "WEB",
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    projectId: input.projectId ?? null,
    topicId: input.topicId ?? null,
    details: a?.kind === "repoToken" ? withRepoToken(input.details, a) : input.details,
  };
}

/**
 * Handelt ein Repo-Token, steht es in jedem Eintrag (`details.repoToken`:
 * Id, Name, Anzeige-Präfix — nie das Geheimnis). Es gibt keine eigene Spalte
 * wie `apiKeyId`; so bleibt „über Repo-Token <Name>“ trotzdem erkennbar.
 */
function withRepoToken(details: Prisma.InputJsonValue | undefined, a: Extract<Actor, { kind: "repoToken" }>): Prisma.InputJsonValue {
  const repoToken = { id: a.repoTokenId, name: a.tokenName, prefix: a.tokenPrefix };
  if (details === undefined) return { repoToken };
  if (typeof details === "object" && details !== null && !Array.isArray(details)) return { ...(details as Record<string, Prisma.InputJsonValue>), repoToken };
  return { value: details, repoToken };
}

/**
 * Schreibt einen Audit-Eintrag. Mit `db` innerhalb einer Transaktion (dann
 * fällt er mit ihr); ohne `db` fehlertolerant — ein gescheiterter Eintrag
 * darf die eigentliche Änderung nicht zurückrollen.
 */
export async function audit(input: AuditInput, db?: Db): Promise<void> {
  if (db) {
    await db.auditLog.create({ data: auditData(input) });
    return;
  }
  try {
    await prisma.auditLog.create({ data: auditData(input) });
  } catch (err) {
    console.error("[audit] Eintrag fehlgeschlagen:", err);
  }
}
