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
 * Eintrag für einen automatisch gespeicherten Stand (`autosave`), in der
 * Transaktion des Speicherns. Ersetzt der Stand die letzte automatische
 * Version (`replacedVersion`; die Regel — gleiche Person, Zeitfenster —
 * entscheidet allein der Dienst mit den Versionen), wird deren Eintrag
 * fortgeschrieben statt ein neuer angelegt: `createdAt` = jetzt, damit alle
 * Leser („Neues“, Sortierung, Aufbewahrung) den letzten Stand sehen;
 * `details` mit der neuen Version, `saves` (Zahl der Speicherungen) und
 * `since` (Zeitpunkt der ersten). Ein inzwischen an einen anderen Ort
 * verschobener Inhalt bekommt einen neuen Eintrag — der alte gehört zum
 * alten Ort.
 */
export async function auditAutosave(
  input: Omit<AuditInput, "details"> & { details: Prisma.InputJsonObject },
  opts: { replacedVersion: number | null; now: Date },
  db: Db,
): Promise<void> {
  const details = { ...input.details, autosave: true, replacedVersion: opts.replacedVersion };
  const data = auditData(input);
  if (opts.replacedVersion !== null) {
    const row = await db.auditLog.findFirst({
      where: {
        entityType: data.entityType,
        entityId: data.entityId,
        action: data.action,
        userId: data.userId,
        channel: data.channel,
        projectId: data.projectId,
        topicId: data.topicId,
        AND: [{ details: { path: ["autosave"], equals: true } }, { details: { path: ["version"], equals: opts.replacedVersion } }],
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, createdAt: true, details: true },
    });
    if (row) {
      const old = row.details as { saves?: unknown; since?: unknown };
      await db.auditLog.update({
        where: { id: row.id },
        data: {
          createdAt: opts.now > row.createdAt ? opts.now : row.createdAt,
          details: {
            ...details,
            saves: (typeof old.saves === "number" ? old.saves : 1) + 1,
            since: typeof old.since === "string" ? old.since : row.createdAt.toISOString(),
          },
        },
      });
      return;
    }
  }
  await db.auditLog.create({ data: { ...data, details: { ...details, saves: 1 } } });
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
