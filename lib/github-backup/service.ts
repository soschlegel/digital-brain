/**
 * Sicherung nach GitHub — Dienste mit Akteur (Oberfläche, MCP).
 * Beschreibung: docs/komponenten/github-sicherung.md.
 *
 * Rechte ausschließlich über lib/access:
 *  - ansehen: Leserecht am Ort (requireGithubBackupView),
 *  - einrichten/ändern/entfernen: Verwalter des Ortes über die Web-Sitzung,
 *    in privaten Projekten nur der Eigentümer (requireGithubBackupConfig),
 *  - auslösen: ab EDITOR, auch per API-Key mit WRITE-Scope
 *    (requireGithubBackupRun).
 * Das Token verlässt diesen Dienst nie: Ansichten nennen nur, DASS eines
 * hinterlegt ist; AuditLog und Fehlermeldungen enthalten es nicht.
 */
import { z } from "zod";

import { requireGithubBackupConfig, requireGithubBackupRun, requireGithubBackupView, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { openSecret, sealSecret } from "@/lib/crypto/secret-box";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { enqueue } from "@/lib/jobs/queue";
import { prisma } from "@/lib/prisma";
import { publish } from "@/lib/realtime/events";

import { checkGithubRepo, type GithubFetch } from "./api";
import { backupEndpoints } from "./config";
import { backupDedupeKey, backupPlaceKey, githubBackupInput, repoLabel, repoWebUrl, type GithubBackupInput, type GithubRepoRef } from "./repo";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Sicherung eines Projekts/Topics nach GitHub (lib/github-backup/run.ts). */
    "github.backup": { targetId: string };
  }
}

declare module "@/lib/realtime/events" {
  interface RealtimeEvents {
    /** Lauf eingereiht, gestartet oder beendet. Mit Ort → erreicht Browser mit Leserecht. */
    "github.backup": { targetId: string; projectId: string; topicId: string | null; state: "queued" | "running" | "done"; ok?: boolean };
  }
}

/** Zweck der Verschlüsselung (secret-box): eigener Schlüssel, nicht als Spiegel-Token zu öffnen. */
export const BACKUP_TOKEN_PURPOSE = "github.backup";

const id = z.string().min(1).max(100);
export const backupPlaceInput = z.object({ projectId: id, topicId: id.nullish() });
export type BackupPlace = z.input<typeof backupPlaceInput>;

export type BackupRunState = "idle" | "queued" | "running";

export type GithubBackupTargetView = {
  id: string;
  repo: GithubRepoRef;
  label: string;
  webUrl: string;
  branch: string;
  configuredBy: string | null;
  status: "NEVER" | "OK" | "FAILED";
  lastRunAt: Date | null;
  lastSuccessAt: Date | null;
  lastCommit: string | null;
  lastChanged: boolean | null;
  lastError: string | null;
  lastSkipped: string[];
  lastSkippedCount: number;
  state: BackupRunState;
};

export type GithubBackupView = {
  target: GithubBackupTargetView | null;
  canConfigure: boolean;
  canRun: boolean;
};

async function runState(targetId: string): Promise<BackupRunState> {
  const job = await prisma.job.findFirst({
    where: { dedupeKey: backupDedupeKey(targetId), status: { in: ["PENDING", "RUNNING"] } },
    select: { status: true },
  });
  if (!job) return "idle";
  return job.status === "RUNNING" ? "running" : "queued";
}

async function loadTarget(place: { projectId: string; topicId?: string | null }) {
  const row = await prisma.githubBackupTarget.findUnique({
    where: { placeKey: backupPlaceKey(place) },
    include: { configuredBy: { select: { name: true, email: true } } },
  });
  // Doppelte Sicherung: Ort muss zur Zeile passen.
  if (row && (row.projectId !== place.projectId || (row.topicId ?? null) !== (place.topicId ?? null))) return null;
  return row;
}

async function toView(row: NonNullable<Awaited<ReturnType<typeof loadTarget>>>): Promise<GithubBackupTargetView> {
  const repo = { owner: row.repoOwner, name: row.repoName };
  return {
    id: row.id,
    repo,
    label: repoLabel(repo),
    webUrl: repoWebUrl(repo),
    branch: row.branch,
    configuredBy: row.configuredBy ? (row.configuredBy.name ?? row.configuredBy.email) : null,
    status: row.status,
    lastRunAt: row.lastRunAt,
    lastSuccessAt: row.lastSuccessAt,
    lastCommit: row.lastCommit,
    lastChanged: row.lastChanged,
    lastError: row.lastError,
    lastSkipped: row.lastSkipped,
    lastSkippedCount: row.lastSkippedCount,
    state: await runState(row.id),
  };
}

/** Stand der Sicherung eines Ortes (ab VIEWER) — ohne Token. */
export async function getGithubBackup(actor: Actor, rawPlace: BackupPlace): Promise<GithubBackupView> {
  const place = backupPlaceInput.parse(rawPlace);
  const access = await requireGithubBackupView(actor, place);
  const row = await loadTarget(place);
  return { target: row ? await toView(row) : null, canConfigure: access.canConfigure, canRun: access.canRun };
}

export type SaveOptions = {
  /** Nur für Tests: HTTP-Aufruf der GitHub-API ersetzen. */
  fetchFn?: GithubFetch;
  apiBase?: string;
};

/**
 * Ziel einrichten oder ändern (Verwalter, Web-Sitzung). Prüft vor dem
 * Speichern über die GitHub-API, dass das Repo existiert, privat ist und das
 * Token schreiben darf. Leeres Token beim Ändern = bisheriges behalten. Wer
 * speichert, wird „eingerichtet von“ — der Umfang künftiger Läufe folgt
 * seinem Leserecht. Andere Repo-/Branch-Angabe beginnt neu (kein Vergleich
 * mit dem letzten Commit des alten Ziels).
 */
export async function saveGithubBackup(actor: Actor, rawPlace: BackupPlace, raw: GithubBackupInput, opts: SaveOptions = {}): Promise<GithubBackupTargetView> {
  const place = backupPlaceInput.parse(rawPlace);
  await requireGithubBackupConfig(actor, place);
  const input = githubBackupInput.parse(raw);
  const existing = await loadTarget(place);

  let token: string;
  if (input.token) token = input.token;
  else if (existing) {
    try {
      token = openSecret(existing.tokenEnc, BACKUP_TOKEN_PURPOSE);
    } catch {
      throw new ValidationError("Das gespeicherte Token lässt sich nicht mehr lesen — bitte neu eingeben.");
    }
  } else throw new ValidationError("Bitte ein Zugriffstoken eingeben.");

  await checkGithubRepo(input.repo, token, { apiBase: opts.apiBase ?? backupEndpoints().apiBase, fetchFn: opts.fetchFn });

  const targetChanged = !existing || existing.repoOwner !== input.repo.owner || existing.repoName !== input.repo.name || existing.branch !== input.branch;
  const data = {
    repoOwner: input.repo.owner,
    repoName: input.repo.name,
    branch: input.branch,
    configuredById: actor.userId,
    ...(input.token ? { tokenEnc: sealSecret(input.token, BACKUP_TOKEN_PURPOSE) } : {}),
    ...(targetChanged ? { status: "NEVER" as const, lastCommit: null, lastChanged: null, lastError: null, lastRunAt: null, lastSuccessAt: null, lastSkipped: [], lastSkippedCount: 0 } : {}),
  };
  const key = backupPlaceKey(place);
  await prisma.$transaction(async (tx) => {
    const row = existing
      ? await tx.githubBackupTarget.update({ where: { id: existing.id }, data })
      : await tx.githubBackupTarget.create({
          data: { ...data, placeKey: key, projectId: place.projectId, topicId: place.topicId ?? null, tokenEnc: sealSecret(token, BACKUP_TOKEN_PURPOSE) },
        });
    await audit(
      {
        actor,
        action: existing ? "github_backup.update" : "github_backup.create",
        entityType: "GithubBackupTarget",
        entityId: row.id,
        projectId: place.projectId,
        topicId: place.topicId ?? null,
        // Nie das Token — nur, ob es ersetzt wurde.
        details: { repo: repoLabel(input.repo), branch: input.branch, tokenChanged: Boolean(input.token) || !existing },
      },
      tx,
    );
  });
  const view = await loadTarget(place);
  if (!view) throw new NotFoundError();
  return toView(view);
}

/** Ziel entfernen (Verwalter, Web-Sitzung). Ein eingereihter Lauf entfällt; ein laufender endet ohne Wirkung auf das Ziel. */
export async function removeGithubBackup(actor: Actor, rawPlace: BackupPlace): Promise<void> {
  const place = backupPlaceInput.parse(rawPlace);
  await requireGithubBackupConfig(actor, place);
  const existing = await loadTarget(place);
  if (!existing) throw new NotFoundError("Für diesen Ort ist keine Sicherung eingerichtet.");
  await prisma.$transaction(async (tx) => {
    await tx.githubBackupTarget.delete({ where: { id: existing.id } });
    await tx.job.deleteMany({ where: { dedupeKey: backupDedupeKey(existing.id), status: "PENDING" } });
    await audit(
      {
        actor,
        action: "github_backup.delete",
        entityType: "GithubBackupTarget",
        entityId: existing.id,
        projectId: place.projectId,
        topicId: place.topicId ?? null,
        details: { repo: repoLabel({ owner: existing.repoOwner, name: existing.repoName }), branch: existing.branch },
      },
      tx,
    );
  });
}

export type RequestResult = {
  /** Neu eingereiht (false: es war schon ein Lauf offen — kein zweiter). */
  queued: boolean;
  target: GithubBackupTargetView;
};

/**
 * Sicherung auslösen (Knopf, MCP): ab EDITOR. Stößt nur den Lauf des
 * hinterlegten Ziels an. Entprellt: Solange ein Lauf eingereiht ist oder
 * läuft, entsteht kein zweiter (dedupeKey).
 */
export async function requestGithubBackup(actor: Actor, rawPlace: BackupPlace): Promise<RequestResult> {
  const place = backupPlaceInput.parse(rawPlace);
  await requireGithubBackupRun(actor, place);
  const row = await loadTarget(place);
  if (!row) throw new ValidationError("Für diesen Ort ist keine Sicherung nach GitHub eingerichtet.");
  const r = await enqueue("github.backup", { targetId: row.id }, { dedupeKey: backupDedupeKey(row.id), maxAttempts: 1 });
  if (!r.deduplicated) await publish("github.backup", { targetId: row.id, projectId: row.projectId, topicId: row.topicId, state: "queued" }).catch(() => undefined);
  await audit({
    actor,
    action: "github_backup.trigger",
    entityType: "GithubBackupTarget",
    entityId: row.id,
    projectId: place.projectId,
    topicId: place.topicId ?? null,
    details: { repo: repoLabel({ owner: row.repoOwner, name: row.repoName }), alreadyQueued: r.deduplicated },
  });
  return { queued: !r.deduplicated, target: await toView(row) };
}
