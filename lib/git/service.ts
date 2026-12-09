/**
 * Repos — Dienste mit Akteur (Web-Oberfläche, später MCP).
 *
 * Rechte ausschließlich über lib/access am Ort des Repos (Projekt bzw.
 * Topic): lesen VIEWER, anlegen/ändern/löschen/abholen EDITOR (wie bei
 * Notizen und Dateien; Löschen ist Inhaltsänderung, keine Verwaltung).
 * Unsichtbares → NotFoundError. Jede Änderung schreibt einen AuditLog-
 * Eintrag. Lesende Git-Funktionen begrenzen Größe und Umfang.
 *
 * Signaturen (für MCP) sind in docs/komponenten/git.md beschrieben.
 */
import { Readable } from "node:stream";

import type { Repo, RepoKind, RepoPushTarget } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { atLeast, readableWhere, requireContentRole, requireRepoCommitter, type Actor, type MemberRole } from "@/lib/access";
import { audit } from "@/lib/audit";
import { crossesProject, lockAtPlace, moveDetails, resolveCrossProjectTarget } from "@/lib/content/move";
import { sealSecret } from "@/lib/crypto/secret-box";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { looksBinary } from "@/lib/rag/extract";
import { moveIndex, removeIndex, requestIndex } from "@/lib/rag/indexing";
import { publish } from "@/lib/realtime/events";

import { checkDeletePaths, commitMessageWithTrailer, decodeCommitFiles, planCommit, REPO_COMMIT_LIMITS } from "./commit-plan";
import { gitUrlPath } from "./links";
import { cancelMirrorSync, ensureMirrorSchedules, mirrorSyncStates, scheduleMirrorSync, TOKEN_PURPOSE, type MirrorSyncState } from "./mirror";
import { mirrorAllowsLocal, parseMirrorUrl } from "./mirror-url";
import { cancelPushMirror, requestPushMirror } from "./push-mirror";
import { pushTargetSummary, type PushTargetSummary } from "./push-mirror-service";
import { repoGitDir } from "./paths";
import {
  branchTip,
  cleanIdent,
  commitDiff,
  commitFilesAsTree,
  headBranch,
  initBareRepo,
  isEmptyRepo,
  listAllFiles,
  listRefs,
  listTree,
  log,
  readBlob,
  readBlobsBatch,
  readCommit,
  removeRepoDir,
  repoExists,
  resolveCommit,
  setHeadBranch,
  statPath,
  type CommitDiff,
  type CommitInfo,
  type GitRef,
  type TreeEntry,
} from "./repo-git";
import { openImportZip, readLimited, ZIP_IMPORT_LIMITS, type ZipImportLimits } from "./zip-import";
import { assertRefName, assertRevision, isCommitId, isValidRepoSlug, normalizeRepoPath, repoSlugFrom } from "./validate";

declare module "@/lib/realtime/events" {
  interface RealtimeEvents {
    /** Repo an einen anderen Ort verschoben — je einmal mit altem und neuem Ort. */
    "repo.moved": { repoId: string; projectId: string; topicId: string | null };
  }
}

// ---------------------------------------------------------------------------
// Eingaben
// ---------------------------------------------------------------------------

const id = z.string().min(1).max(100);
const name = z.string().trim().min(1, "Name fehlt.").max(100, "Name ist zu lang (höchstens 100 Zeichen).");
const slug = z
  .string()
  .trim()
  .toLowerCase()
  .refine(isValidRepoSlug, "Kurzname: Kleinbuchstaben, Ziffern, - _ . (beginnt mit Buchstabe/Ziffer, nicht auf .git).");
const description = z.string().trim().max(1000, "Beschreibung ist zu lang.");
const branch = z.string().trim().min(1).max(200);
/** Minuten zwischen zwei Abrufen; 0/null = nur von Hand. Höchstens eine Woche. */
const interval = z.number().int().min(0).max(7 * 24 * 60).nullable();
const token = z.string().trim().max(4000, "Token ist zu lang.");

export const createRepoInput = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("HOSTED"),
    projectId: id,
    topicId: id.nullish(),
    name,
    slug: slug.optional(),
    description: description.default(""),
    defaultBranch: branch.default("main"),
  }),
  z.object({
    kind: z.literal("MIRROR"),
    projectId: id,
    topicId: id.nullish(),
    name,
    slug: slug.optional(),
    description: description.default(""),
    remoteUrl: z.string().trim().min(1, "Quell-URL fehlt."),
    /** Für private Quellen; leer/fehlend = ohne Anmeldung. Gespeichert verschlüsselt. */
    accessToken: token.nullish(),
    syncIntervalMinutes: interval.default(60),
  }),
]);
export type CreateRepoInput = z.input<typeof createRepoInput>;

export const updateRepoInput = z.object({
  name: name.optional(),
  /** Ändert die Git-Adresse. */
  slug: slug.optional(),
  description: description.optional(),
  /** Nur HOSTED: muss als Branch existieren (außer im leeren Repo). */
  defaultBranch: branch.optional(),
  /** Nur MIRROR. */
  remoteUrl: z.string().trim().min(1).optional(),
  /** Nur MIRROR: Text = neu setzen, null = entfernen, fehlend = unverändert. */
  accessToken: token.nullable().optional(),
  syncIntervalMinutes: interval.optional(),
});
export type UpdateRepoInput = z.input<typeof updateRepoInput>;

// ---------------------------------------------------------------------------
// Ausgaben
// ---------------------------------------------------------------------------

export type RepoSummary = {
  id: string;
  projectId: string;
  topicId: string | null;
  slug: string;
  name: string;
  description: string;
  kind: RepoKind;
  /** Nur MIRROR. Nie mit Zugangsdaten. */
  remoteUrl: string | null;
  /** Nur MIRROR: ist ein Token hinterlegt? (Der Wert selbst wird nie ausgegeben.) */
  hasToken: boolean;
  defaultBranch: string;
  lastPushedAt: Date | null;
  lastSyncedAt: Date | null;
  lastSyncError: string | null;
  syncIntervalMinutes: number | null;
  sync: MirrorSyncState | null;
  /** Nur HOSTED: Stand des Push-Ziels (ohne Token, Adresse ohne Zugangsdaten); null = keins. */
  pushTarget: PushTargetSummary | null;
  /** Pfad der Git-Adresse (ohne Host), z. B. `/git/projekt/repo.git`. */
  gitPath: string;
  createdAt: Date;
  updatedAt: Date;
};

export type RepoDetail = RepoSummary & {
  role: MemberRole;
  canEdit: boolean;
  projectSlug: string;
  topicSlug: string | null;
};

type RepoRow = Repo & { project: { slug: string }; topic: { slug: string } | null; pushTarget: RepoPushTarget | null };

const withPlace = { project: { select: { slug: true } }, topic: { select: { slug: true } }, pushTarget: true } as const;

function toSummary(r: RepoRow, sync: MirrorSyncState | null): RepoSummary {
  return {
    id: r.id,
    projectId: r.projectId,
    topicId: r.topicId,
    slug: r.slug,
    name: r.name,
    description: r.description,
    kind: r.kind,
    remoteUrl: r.kind === "MIRROR" ? r.remoteUrl : null,
    hasToken: Boolean(r.accessTokenEnc),
    defaultBranch: r.defaultBranch,
    lastPushedAt: r.lastPushedAt,
    lastSyncedAt: r.lastSyncedAt,
    lastSyncError: r.lastSyncError,
    syncIntervalMinutes: r.syncIntervalMinutes,
    sync,
    pushTarget: r.kind === "HOSTED" && r.pushTarget ? pushTargetSummary(r.pushTarget) : null,
    gitPath: gitUrlPath(r.project.slug, r.slug),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function auditBase(r: Pick<Repo, "id" | "projectId" | "topicId">) {
  return { entityType: "Repo", entityId: r.id, projectId: r.projectId, topicId: r.topicId };
}

async function requireRepo(actor: Actor, repoId: string, min: MemberRole): Promise<{ repo: RepoRow; role: MemberRole }> {
  const repo = await prisma.repo.findUnique({ where: { id: id.parse(repoId) }, include: withPlace });
  if (!repo) throw new NotFoundError("Repo nicht gefunden.");
  const role = await requireContentRole(actor, { projectId: repo.projectId, topicId: repo.topicId }, min);
  return { repo, role };
}

function normalizedRemote(raw: string): string {
  return parseMirrorUrl(raw, { allowLocal: mirrorAllowsLocal() }).toString();
}

// ---------------------------------------------------------------------------
// Verwaltung der Repos
// ---------------------------------------------------------------------------

/** Repos an einem Ort (`topicId` gesetzt = des Topics, sonst direkt am Projekt), nach Name. */
export async function listRepos(actor: Actor, place: { projectId: string; topicId?: string | null }): Promise<RepoSummary[]> {
  await requireContentRole(actor, place, "VIEWER");
  const rows = await prisma.repo.findMany({
    where: { projectId: place.projectId, topicId: place.topicId ?? null },
    orderBy: { name: "asc" },
    include: withPlace,
  });
  const mirrors = rows.filter((r) => r.kind === "MIRROR").map((r) => r.id);
  if (mirrors.length) await ensureMirrorSchedules(mirrors).catch(() => undefined);
  const states = await mirrorSyncStates(mirrors);
  return rows.map((r) => toSummary(r, states.get(r.id) ?? null));
}

/**
 * Zahl der Repos eines Projekts (auch in Topics), die der Akteur lesen darf —
 * für den Hinweis beim Ändern des Projekt-Kurznamens (er steht in jeder
 * Clone-Adresse). Verborgene Topics zählen nicht mit (kein Wissen über
 * Unsichtbares).
 */
export async function countReadableProjectRepos(actor: Actor, projectId: string): Promise<number> {
  return prisma.repo.count({ where: { projectId, AND: [await readableWhere(actor, { projectId })] } });
}

export async function getRepo(actor: Actor, repoId: string): Promise<RepoDetail> {
  const { repo, role } = await requireRepo(actor, repoId, "VIEWER");
  const states = repo.kind === "MIRROR" ? await mirrorSyncStates([repo.id]) : null;
  return {
    ...toSummary(repo, states?.get(repo.id) ?? null),
    role,
    canEdit: atLeast(role, "EDITOR"),
    projectSlug: repo.project.slug,
    topicSlug: repo.topic?.slug ?? null,
  };
}

/** Repo über Projekt und Kurzname (Seiten, Git-Adresse). Unsichtbar → NotFoundError. */
export async function getRepoBySlug(actor: Actor, projectId: string, repoSlug: string): Promise<RepoDetail> {
  const r = await prisma.repo.findUnique({ where: { projectId_slug: { projectId: id.parse(projectId), slug: repoSlug.toLowerCase() } }, select: { id: true } });
  if (!r) throw new NotFoundError("Repo nicht gefunden.");
  return getRepo(actor, r.id);
}

async function uniqueSlug(projectId: string, wanted: string | undefined, fromName: string): Promise<string> {
  if (wanted) {
    const taken = await prisma.repo.findUnique({ where: { projectId_slug: { projectId, slug: wanted } }, select: { id: true } });
    if (taken) throw new ConflictError(`Kurzname „${wanted}“ ist in diesem Projekt schon vergeben.`);
    return wanted;
  }
  const base = repoSlugFrom(fromName);
  for (let i = 1; i < 100; i++) {
    const candidate = i === 1 ? base : `${base.slice(0, 75)}-${i}`;
    const taken = await prisma.repo.findUnique({ where: { projectId_slug: { projectId, slug: candidate } }, select: { id: true } });
    if (!taken) return candidate;
  }
  throw new ConflictError("Kein freier Kurzname gefunden — bitte selbst einen angeben.");
}

/**
 * Legt ein Repo an. HOSTED: leeres Bare-Repo mit Standard-Branch (main).
 * MIRROR: Quelle (nur https) + optional Token (verschlüsselt) + Intervall;
 * der erste Abruf wird sofort eingestellt.
 */
export async function createRepo(actor: Actor, raw: CreateRepoInput): Promise<RepoDetail> {
  const input = createRepoInput.parse(raw);
  await requireContentRole(actor, { projectId: input.projectId, topicId: input.topicId }, "EDITOR");
  if (input.topicId) {
    const t = await prisma.topic.findUnique({ where: { id: input.topicId }, select: { projectId: true } });
    if (!t || t.projectId !== input.projectId) throw new ValidationError("Topic gehört nicht zu diesem Projekt.");
  }
  const defaultBranch = input.kind === "HOSTED" ? assertRefName(input.defaultBranch, "Standard-Branch") : "main";
  const remoteUrl = input.kind === "MIRROR" ? normalizedRemote(input.remoteUrl) : null;
  const tokenEnc = input.kind === "MIRROR" && input.accessToken ? sealSecret(input.accessToken, TOKEN_PURPOSE) : null;
  const repoSlug = await uniqueSlug(input.projectId, input.slug, input.name);

  let repo: Repo;
  try {
    repo = await prisma.$transaction(async (tx) => {
      const r = await tx.repo.create({
        data: {
          projectId: input.projectId,
          topicId: input.topicId ?? null,
          slug: repoSlug,
          name: input.name,
          description: input.description,
          kind: input.kind,
          defaultBranch,
          remoteUrl,
          accessTokenEnc: tokenEnc,
          syncIntervalMinutes: input.kind === "MIRROR" ? input.syncIntervalMinutes || null : null,
          createdById: actor.userId,
        },
      });
      await audit({ actor, action: "repo.create", ...auditBase(r), details: { name: r.name, slug: r.slug, kind: r.kind, remoteUrl } }, tx);
      return r;
    });
  } catch (err) {
    if (err instanceof Error && "code" in err && (err as { code?: string }).code === "P2002") throw new ConflictError(`Kurzname „${repoSlug}“ ist schon vergeben.`);
    throw err;
  }

  try {
    await initBareRepo(repoGitDir(repo.id), defaultBranch);
  } catch (err) {
    // Ohne Verzeichnis kein Repo: Datensatz wieder entfernen.
    await prisma.repo.delete({ where: { id: repo.id } }).catch(() => undefined);
    await removeRepoDir(repoGitDir(repo.id)).catch(() => undefined);
    throw err;
  }
  if (repo.kind === "MIRROR") await scheduleMirrorSync(repo.id);
  return getRepo(actor, repo.id);
}

/** Umbenennen und Einstellungen ändern (EDITOR). */
export async function updateRepo(actor: Actor, repoId: string, raw: UpdateRepoInput): Promise<RepoDetail> {
  const input = updateRepoInput.parse(raw);
  const { repo } = await requireRepo(actor, repoId, "EDITOR");
  const data: Partial<Repo> = {};
  const changes: Record<string, unknown> = {};

  if (input.name !== undefined && input.name !== repo.name) data.name = changes.name = input.name;
  if (input.description !== undefined && input.description !== repo.description) data.description = changes.description = input.description;
  if (input.slug !== undefined && input.slug !== repo.slug) {
    data.slug = changes.slug = await uniqueSlug(repo.projectId, input.slug, repo.name);
  }
  if (repo.kind === "HOSTED") {
    if (input.remoteUrl !== undefined || input.accessToken !== undefined || input.syncIntervalMinutes !== undefined) {
      throw new ValidationError("Quelle, Token und Intervall gibt es nur bei Spiegeln.");
    }
    if (input.defaultBranch !== undefined && input.defaultBranch !== repo.defaultBranch) {
      const b = assertRefName(input.defaultBranch, "Standard-Branch");
      const gitDir = repoGitDir(repo.id);
      if (!(await isEmptyRepo(gitDir)) && !(await resolveCommit(gitDir, b)) ) throw new ValidationError(`Branch „${b}“ gibt es nicht.`);
      data.defaultBranch = changes.defaultBranch = b;
    }
  } else {
    if (input.defaultBranch !== undefined && input.defaultBranch !== repo.defaultBranch) {
      throw new ValidationError("Der Standard-Branch eines Spiegels folgt der Quelle.");
    }
    if (input.remoteUrl !== undefined) {
      const url = normalizedRemote(input.remoteUrl);
      if (url !== repo.remoteUrl) data.remoteUrl = changes.remoteUrl = url;
    }
    if (input.accessToken !== undefined) {
      data.accessTokenEnc = input.accessToken ? sealSecret(input.accessToken, TOKEN_PURPOSE) : null;
      changes.accessToken = input.accessToken ? "gesetzt" : "entfernt";
    }
    if (input.syncIntervalMinutes !== undefined && (input.syncIntervalMinutes || null) !== repo.syncIntervalMinutes) {
      data.syncIntervalMinutes = changes.syncIntervalMinutes = input.syncIntervalMinutes || null;
    }
  }
  if (Object.keys(data).length === 0) return getRepo(actor, repo.id);

  try {
    await prisma.$transaction(async (tx) => {
      await tx.repo.update({ where: { id: repo.id }, data });
      await audit({ actor, action: "repo.update", ...auditBase(repo), details: changes as Record<string, string | number | null> }, tx);
    });
  } catch (err) {
    if (err instanceof Error && "code" in err && (err as { code?: string }).code === "P2002") throw new ConflictError("Kurzname ist schon vergeben.");
    throw err;
  }
  if (data.defaultBranch) {
    const gitDir = repoGitDir(repo.id);
    if (await repoExists(gitDir)) await setHeadBranch(gitDir, data.defaultBranch);
    await requestIndex("REPO", repo.id);
  }
  if (repo.kind === "MIRROR" && ("remoteUrl" in data || "accessTokenEnc" in data || "syncIntervalMinutes" in data)) {
    await cancelMirrorSync(repo.id);
    if ("remoteUrl" in data || "accessTokenEnc" in data) await scheduleMirrorSync(repo.id);
    else await ensureMirrorSchedules([repo.id]);
  }
  // Name/Kurzname: Titel und Links der Suchtreffer kommen zur Suchzeit aus
  // der Registry — der Index muss dafür nicht neu gebaut werden.
  return getRepo(actor, repo.id);
}

/** Löscht Repo, Bare-Repo-Verzeichnis und Suchindex (EDITOR). */
export async function deleteRepo(actor: Actor, repoId: string): Promise<void> {
  const { repo } = await requireRepo(actor, repoId, "EDITOR");
  await prisma.$transaction(async (tx) => {
    await tx.repo.delete({ where: { id: repo.id } });
    await removeIndex("REPO", repo.id, tx);
    await audit({ actor, action: "repo.delete", ...auditBase(repo), details: { name: repo.name, slug: repo.slug, kind: repo.kind } }, tx);
  });
  await cancelMirrorSync(repo.id).catch(() => undefined);
  await cancelPushMirror(repo.id).catch(() => undefined);
  await removeRepoDir(repoGitDir(repo.id));
  // Verzeichnisse von Repos gelöschter Projekte/Topics räumt der Worker-Job
  // "maintenance.cleanup" weg (mit Prüfung, dass DATA_DIR zu dieser Datenbank gehört).
}

/**
 * Verschiebt das Repo in ein anderes Topic desselben Projekts (`topicId`
 * null = direkt ans Projekt). Braucht EDITOR am alten UND am neuen Ort.
 *
 * Die Git-Adresse `/git/<projekt>/<kurzname>.git` hängt nicht vom Topic ab
 * und bleibt gleich; der Kurzname ist je Projekt eindeutig, kann beim
 * Verschieben innerhalb des Projekts also nicht kollidieren (trotzdem
 * geprüft, falls sich das Schema je ändert). Die Chunks wechseln in derselben
 * Transaktion den Ort (Rechtefilter der Suche stimmt sofort). Was sich
 * ändert: API-Keys mit Topic-Scope greifen nach ihrem Topic — ein Key nur
 * für das alte Topic kann danach nicht mehr klonen.
 *
 * Mit `projectId` eines anderen Projekts wandert das Repo über die
 * Projektgrenze (lib/content/move.ts): Die Clone-Adresse ändert sich dann
 * auf `/git/<zielprojekt>/<kurzname>.git`; ist der Kurzname im Zielprojekt
 * vergeben, wird abgelehnt (nichts umbenannt). Das Bare-Repo liegt unter
 * seiner Id (lib/git/paths.ts), der Abruf-Zeitplan eines Spiegels hängt an
 * der Id, Quelle und Token stehen in der Zeile — alles wandert unverändert mit.
 */
export async function moveRepo(actor: Actor, repoId: string, target: { topicId: string | null; projectId?: string | null }): Promise<RepoDetail> {
  const { repo } = await requireRepo(actor, repoId, "EDITOR");
  const from = { projectId: repo.projectId, topicId: repo.topicId };
  let to: { projectId: string; topicId: string | null };
  if (crossesProject(from, target)) {
    to = await resolveCrossProjectTarget(actor, target);
  } else {
    const topicId = target.topicId ? id.parse(target.topicId) : null;
    if (topicId === repo.topicId) return getRepo(actor, repo.id);
    if (topicId) {
      const t = await prisma.topic.findUnique({ where: { id: topicId }, select: { projectId: true } });
      if (!t || t.projectId !== repo.projectId) throw new ValidationError("Ziel-Topic gehört nicht zu diesem Projekt.");
    }
    await requireContentRole(actor, { projectId: repo.projectId, topicId }, "EDITOR");
    to = { projectId: repo.projectId, topicId };
  }
  const cross = to.projectId !== from.projectId;

  try {
    await prisma.$transaction(async (tx) => {
      await lockAtPlace(tx, "repo", repo.id, from);
      const clash = await tx.repo.findFirst({ where: { projectId: to.projectId, slug: repo.slug, id: { not: repo.id } }, select: { id: true } });
      if (clash) {
        throw new ConflictError(
          cross
            ? `Kurzname „${repo.slug}“ ist im Zielprojekt schon vergeben. Bitte das Repo vorher umbenennen (Kurzname in den Einstellungen).`
            : `Kurzname „${repo.slug}“ ist am Ziel schon vergeben.`,
        );
      }
      const moved = await tx.repo.update({ where: { id: repo.id }, data: { projectId: to.projectId, topicId: to.topicId } });
      await moveIndex("REPO", repo.id, to, tx);
      await audit({ actor, action: "repo.move", ...auditBase(moved), details: moveDetails(from, to, cross ? { slug: repo.slug } : {}) }, tx);
      for (const p of [from, to]) await publish("repo.moved", { repoId: repo.id, projectId: p.projectId, topicId: p.topicId }, tx);
    });
  } catch (err) {
    // Gleichzeitig vergebener Kurzname: Eindeutigkeit der Datenbank greift.
    if (err instanceof Error && "code" in err && (err as { code?: string }).code === "P2002") {
      throw new ConflictError(`Kurzname „${repo.slug}“ ist im Zielprojekt schon vergeben.`);
    }
    throw err;
  }
  // Ein gerade laufender Index-Lauf verwirft sein Ergebnis (Ort geändert) — neu einstellen.
  await requestIndex("REPO", repo.id);
  return getRepo(actor, repo.id);
}

/** Spiegel jetzt abholen (EDITOR). */
export async function syncMirrorNow(actor: Actor, repoId: string): Promise<void> {
  const { repo } = await requireRepo(actor, repoId, "EDITOR");
  if (repo.kind !== "MIRROR") throw new ValidationError("Nur Spiegel lassen sich abholen.");
  await scheduleMirrorSync(repo.id);
  await audit({ actor, action: "repo.sync", ...auditBase(repo) });
}

/** Suchindex des Repos vollständig neu aufbauen (EDITOR). */
export async function rebuildRepoIndex(actor: Actor, repoId: string): Promise<void> {
  const { repo } = await requireRepo(actor, repoId, "EDITOR");
  await prisma.repo.update({ where: { id: repo.id }, data: { indexedCommit: null } });
  await requestIndex("REPO", repo.id);
  await audit({ actor, action: "index.request", ...auditBase(repo), details: { full: true } });
}

// ---------------------------------------------------------------------------
// ZIP-Import
// ---------------------------------------------------------------------------

export const importZipInput = z
  .object({
    /** Vorhandenes eigenes Repo (kein Spiegel) … */
    repoId: id.optional(),
    /** … oder ein neues Repo an diesem Ort. */
    projectId: id.optional(),
    topicId: id.nullish(),
    name: name.optional(),
    slug: slug.optional(),
    /** Name der hochgeladenen Datei (nur für Nachricht und Protokoll). */
    fileName: z
      .string()
      .trim()
      .max(255, "Dateiname ist zu lang.")
      .transform((v) => v.slice(Math.max(v.lastIndexOf("/"), v.lastIndexOf("\\")) + 1).replace(/[\u0000-\u001f\u007f]/g, "") || "upload.zip"),
    message: z.string().trim().max(2000, "Commit-Nachricht ist zu lang (höchstens 2000 Zeichen).").optional(),
  })
  .refine((v) => Boolean(v.repoId) !== Boolean(v.projectId), "Entweder ein vorhandenes Repo oder ein Projekt für ein neues Repo angeben.")
  .refine((v) => Boolean(v.repoId) || Boolean(v.name), "Name des neuen Repos fehlt.");
export type ImportZipInput = z.input<typeof importZipInput>;

export type ImportZipResult = {
  repo: RepoDetail;
  /** Neuer Commit bzw. bei unverändertem Inhalt der bisherige. */
  commit: string;
  changed: boolean;
  created: boolean;
  files: number;
  /** Entfernter gemeinsamer Wurzelordner. */
  strippedRoot: string | null;
};

/** Neutrale Absenderangabe der App für Commits, die sie selbst schreibt. */
const IMPORT_COMMITTER = { name: "Digital Brain", email: "import@digital-brain.invalid" } as const;

/**
 * ZIP als neuen Commit importieren: in ein vorhandenes eigenes Repo (EDITOR,
 * kein Spiegel) oder in ein dabei angelegtes (EDITOR am Ort). Der Baum des
 * Commits entspricht genau dem ZIP-Inhalt (vollständiger Ersatz), Ziel ist
 * der Standard-Branch (im leeren Repo wird er angelegt). Rechte werden
 * VOR dem Lesen des Inhalts geprüft. Autor = angemeldete Person (Name,
 * neutrale No-Reply-Adresse), Eintragender = die App. Danach wie nach einem
 * Push: Zeitpunkt, HEAD, Index-Job, Ereignis `git.pushed`, AuditLog
 * `repo.import`. Grenzen und Prüfungen: zip-import.ts.
 */
export async function importRepoZip(
  actor: Actor,
  raw: ImportZipInput,
  content: Buffer | ReadableStream<Uint8Array> | AsyncIterable<Uint8Array>,
  limits: ZipImportLimits = ZIP_IMPORT_LIMITS,
): Promise<ImportZipResult> {
  const input = importZipInput.parse(raw);
  if (input.repoId) {
    const { repo } = await requireRepo(actor, input.repoId, "EDITOR");
    if (repo.kind !== "HOSTED") throw new ValidationError("Spiegel sind schreibgeschützt — ZIP-Import nur in eigene Repos.");
  } else {
    await requireContentRole(actor, { projectId: input.projectId!, topicId: input.topicId }, "EDITOR");
  }

  const buffer = Buffer.isBuffer(content) ? content : await readLimited(content, limits.maxZipBytes);
  const zip = await openImportZip(buffer, limits);
  let created: RepoDetail | null = null;
  try {
    let repoId = input.repoId;
    if (!repoId) {
      created = await createRepo(actor, { kind: "HOSTED", projectId: input.projectId!, topicId: input.topicId ?? null, name: input.name!, slug: input.slug });
      repoId = created.id;
    }
    // Neu laden (Standard-Branch kann sich seit der Prüfung geändert haben).
    const { repo } = await requireRepo(actor, repoId, "EDITOR");
    const gitDir = repoGitDir(repo.id);
    const branch = repo.defaultBranch;
    const parent = await resolveCommit(gitDir, branch);
    const user = await prisma.user.findUnique({ where: { id: actor.userId }, select: { name: true } });
    const result = await commitFilesAsTree(gitDir, {
      branch,
      files: zip.files,
      message: input.message || `ZIP-Import ${input.fileName}`,
      author: cleanIdent({ name: user?.name ?? "", email: `nutzer-${actor.userId}@digital-brain.invalid` }, "Digital Brain"),
      committer: IMPORT_COMMITTER,
      parent,
    });

    if (result.changed) {
      if ((await headBranch(gitDir)) !== branch) await setHeadBranch(gitDir, branch);
      const updated = await prisma.repo.update({ where: { id: repo.id }, data: { lastPushedAt: new Date() } });
      await requestIndex("REPO", repo.id);
      await publish("git.pushed", { repoId: repo.id, projectId: updated.projectId, topicId: updated.topicId });
      // Push-Ziel: nach der Ruhezeit übertragen (ein Fehler hier stört den Import nicht).
      await requestPushMirror(repo.id).catch(() => undefined);
    }
    await audit({
      actor,
      action: "repo.import",
      ...auditBase(repo),
      details: { fileName: input.fileName, files: zip.files.length, commit: result.commit, changed: result.changed, created: Boolean(created), branch },
    });
    return { repo: await getRepo(actor, repo.id), ...result, created: Boolean(created), files: zip.files.length, strippedRoot: zip.strippedRoot };
  } catch (err) {
    // Neu angelegtes Repo ohne Inhalt nicht liegen lassen.
    if (created) {
      await prisma.repo.delete({ where: { id: created.id } }).catch(() => undefined);
      await removeRepoDir(repoGitDir(created.id)).catch(() => undefined);
    }
    throw err;
  } finally {
    zip.close();
  }
}

// ---------------------------------------------------------------------------
// Commit einzelner Dateien (MCP commit_repo_files)
// ---------------------------------------------------------------------------

const commitPath = z.string().min(1).max(REPO_COMMIT_LIMITS.maxPathChars);

export const commitFilesInput = z.object({
  /** Ziel-Branch; Standard: Standard-Branch des Repos. */
  branch: branch.optional(),
  /** Commit, auf dem der Aufrufer aufsetzt (volle oder abgekürzte Id, ≥ 7 Zeichen). Pflicht, außer im leeren Repo. */
  baseCommit: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[0-9a-f]{7,64}$/, "base_commit muss eine Commit-Id sein (mindestens 7 Hex-Zeichen).")
    .optional(),
  /** Branch neu anlegen (auf `baseCommit` bzw. der Spitze des Standard-Branches). */
  createBranch: z.boolean().default(false),
  message: z.string().trim().min(1, "Commit-Nachricht fehlt.").max(REPO_COMMIT_LIMITS.maxMessageChars, "Commit-Nachricht ist zu lang (höchstens 2000 Zeichen)."),
  files: z
    .array(
      z.object({
        path: commitPath,
        // base64 von 5 MB ≈ 6,7 Mio. Zeichen; die eigentliche Grenze prüft decodeCommitFiles.
        content: z.string().max(8 * 1024 * 1024, "Inhalt ist zu groß."),
        encoding: z.enum(["utf8", "base64"]).default("utf8"),
        executable: z.boolean().optional(),
      }),
    )
    .max(REPO_COMMIT_LIMITS.maxFiles, `Höchstens ${REPO_COMMIT_LIMITS.maxFiles} Dateien je Commit.`)
    .default([]),
  delete: z.array(commitPath).max(REPO_COMMIT_LIMITS.maxDeletes, `Höchstens ${REPO_COMMIT_LIMITS.maxDeletes} Löschungen je Commit.`).default([]),
});
export type CommitFilesInput = z.input<typeof commitFilesInput>;

export type CommitFilesResult = {
  repo: RepoDetail;
  branch: string;
  /** Neuer Commit; ohne Änderung der bisherige Stand (bzw. die Basis). */
  commit: string;
  /** Stand des Branches vorher (null = Branch bzw. Repo war leer). */
  previousCommit: string | null;
  changed: boolean;
  createdBranch: boolean;
  written: string[];
  deleted: string[];
};

/** Fehlermeldung bei veraltetem Stand — nennt die aktuelle Spitze, damit der Aufrufer neu lesen kann. */
function staleBase(branchName: string, tip: string): ConflictError {
  return new ConflictError(`Der Branch „${branchName}“ steht inzwischen auf ${tip} — nichts wurde geschrieben.`);
}

/**
 * Standard-Branch und HEAD nach einem Schreiben nachziehen — wie nach einem
 * Push (http.ts): existiert der gesetzte Standard-Branch nicht (erster Commit
 * im leeren Repo auf einem anderen Branch), main → master → erster.
 */
async function settleDefaultBranch(gitDir: string, current: string): Promise<string> {
  const branches = (await listRefs(gitDir)).filter((r) => r.kind === "branch").map((r) => r.name);
  let defaultBranch = current;
  if (branches.length > 0 && !branches.includes(defaultBranch)) {
    defaultBranch = branches.find((b) => b === "main") ?? branches.find((b) => b === "master") ?? branches[0];
  }
  if (branches.includes(defaultBranch) && (await headBranch(gitDir)) !== defaultBranch) await setHeadBranch(gitDir, defaultBranch);
  return defaultBranch;
}

/**
 * Commit einzelner Dateien in ein eigenes Repo (Regel 5b in lib/access,
 * `requireRepoCommitter`): ändert NUR die genannten Pfade auf dem Stand des
 * Branches — alle übrigen Dateien bleiben (anders als der ZIP-Import).
 *
 * Konflikte: `baseCommit` muss der aktuellen Spitze des Branches
 * entsprechen, sonst ConflictError mit der Spitze und nichts wird
 * geschrieben (kein Mergen, kein Rebase). Ein gleichzeitiger Push zwischen
 * Prüfung und Schreiben scheitert an `update-ref` mit erwartetem Altwert —
 * ebenfalls ConflictError, nie ein verlorener Commit. Nur `refs/heads/*`;
 * Branches werden nie gelöscht oder zurückgesetzt.
 *
 * Danach wie nach einem Push: Standard-Branch/HEAD, `lastPushedAt`,
 * Index-Job, Ereignis `git.pushed`; AuditLog `repo.commit` (Branch, alter und
 * neuer Commit, Zahl der Dateien — keine Inhalte), auch ohne Änderung.
 */
export async function commitRepoFiles(actor: Actor, repoId: string, raw: CommitFilesInput): Promise<CommitFilesResult> {
  const input = commitFilesInput.parse(raw);
  const found = await prisma.repo.findUnique({ where: { id: id.parse(repoId) }, select: { id: true, projectId: true, topicId: true, kind: true } });
  if (!found) throw new NotFoundError("Repo nicht gefunden.");
  await requireRepoCommitter(actor, found);

  // Eingaben vollständig prüfen, bevor git läuft.
  const decoded = decodeCommitFiles(input.files);
  const deletes = checkDeletePaths(input.delete);
  if (decoded.length === 0 && deletes.length === 0) throw new ValidationError("Nichts zu tun: weder Dateien noch Löschungen angegeben.");

  const { repo } = await requireRepo(actor, found.id, "EDITOR");
  const gitDir = repoGitDir(repo.id);
  if (!(await repoExists(gitDir))) throw new NotFoundError("Repo nicht gefunden.");
  const branchName = assertRefName(input.branch ?? repo.defaultBranch, "Branch-Name");
  const empty = await isEmptyRepo(gitDir);
  const tip = empty ? null : await branchTip(gitDir, branchName);

  // Elternteil des neuen Commits bestimmen.
  let parent: string | null;
  let createdBranch = false;
  if (empty) {
    if (input.baseCommit) throw new ValidationError("Das Repo ist leer — base_commit weglassen.");
    parent = null;
    createdBranch = true;
  } else if (tip) {
    if (input.createBranch) throw new ValidationError(`Den Branch „${branchName}“ gibt es schon — create_branch weglassen und base_commit angeben.`);
    if (!input.baseCommit) throw new ValidationError(`base_commit fehlt: aktuelle Spitze von „${branchName}“ ist ${tip}.`);
    const base = await resolveCommit(gitDir, input.baseCommit);
    if (base !== tip) throw staleBase(branchName, tip);
    parent = tip;
  } else {
    if (!input.createBranch) {
      throw new ValidationError(`Den Branch „${branchName}“ gibt es nicht. Zum Anlegen create_branch: true setzen (Basis: base_commit oder der Standard-Branch).`);
    }
    if (input.baseCommit) {
      parent = await resolveCommit(gitDir, input.baseCommit);
      if (!parent) throw new NotFoundError("base_commit nicht gefunden.");
    } else {
      parent = await branchTip(gitDir, repo.defaultBranch);
      if (!parent) throw new ValidationError("Der Standard-Branch fehlt — base_commit angeben.");
    }
    createdBranch = true;
  }

  const existing = parent ? await listAllFiles(gitDir, parent) : [];
  const plan = planCommit({ files: decoded, deletes, existing });

  const user = await prisma.user.findUnique({ where: { id: actor.userId }, select: { name: true } });
  const key = actor.kind === "apiKey" ? await prisma.apiKey.findUnique({ where: { id: actor.apiKeyId }, select: { name: true, prefix: true } }) : null;
  const expectedOld = tip;
  let result: { commit: string; changed: boolean };
  try {
    result = await commitFilesAsTree(gitDir, {
      branch: branchName,
      files: plan.files.map((f) => ({ path: f.path, size: f.data.length, executable: f.executable, open: async () => Readable.from([f.data]) })),
      deletes: plan.deletes,
      keepOtherFiles: true,
      message: commitMessageWithTrailer(input.message, key),
      author: cleanIdent({ name: user?.name ?? "", email: `nutzer-${actor.userId}@digital-brain.invalid` }, "Digital Brain"),
      committer: IMPORT_COMMITTER,
      parent,
      expectedOld,
      reflogMessage: key ? `commit über API-Key ${key.prefix}` : "commit über die App",
    });
  } catch (err) {
    if (err instanceof ConflictError) {
      // Zwischen Prüfung und Schreiben gepusht: aktuelle Spitze nennen.
      const now = await branchTip(gitDir, branchName);
      throw now ? staleBase(branchName, now) : err;
    }
    throw err;
  }
  if (!result.changed) createdBranch = false;

  if (result.changed) {
    const defaultBranch = await settleDefaultBranch(gitDir, repo.defaultBranch);
    // Ort aus der aktualisierten Zeile: das Repo kann inzwischen verschoben worden sein.
    const updated = await prisma.repo.update({ where: { id: repo.id }, data: { lastPushedAt: new Date(), defaultBranch } });
    await requestIndex("REPO", repo.id);
    await publish("git.pushed", { repoId: repo.id, projectId: updated.projectId, topicId: updated.topicId });
    // Push-Ziel: übertragen wird nur der Standard-Branch; das prüft der Lauf selbst.
    await requestPushMirror(repo.id).catch(() => undefined);
  }
  await audit({
    actor,
    action: "repo.commit",
    ...auditBase(repo),
    details: {
      branch: branchName,
      previousCommit: tip,
      commit: result.commit,
      changed: result.changed,
      createdBranch,
      files: plan.files.length,
      deleted: plan.deletes.length,
      ...(key ? { keyName: key.name, keyPrefix: key.prefix } : {}),
    },
  });
  return {
    repo: await getRepo(actor, repo.id),
    branch: branchName,
    commit: result.commit,
    previousCommit: tip,
    changed: result.changed,
    createdBranch,
    written: plan.files.map((f) => f.path),
    deleted: plan.deletes,
  };
}

/**
 * Commits, die über einen API-Key in die App geschrieben wurden (AuditLog
 * `repo.commit`), mit dem Namen des Keys zum Zeitpunkt des Commits — für den
 * dezenten Hinweis im Verlauf und am Commit. Aus dem AuditLog statt aus dem
 * Trailer, weil ein Trailer auch per Hand in eine Nachricht geschrieben
 * werden kann. Leserecht am Repo genügt (wie der Verlauf selbst).
 */
export async function repoCommitOrigins(actor: Actor, repoId: string, oids: readonly string[]): Promise<Map<string, { keyName: string }>> {
  const { repo } = await requireRepo(actor, repoId, "VIEWER");
  const wanted = [...new Set(oids.filter((o) => /^[0-9a-f]{40,64}$/.test(o)))].slice(0, 200);
  const out = new Map<string, { keyName: string }>();
  if (wanted.length === 0) return out;
  const rows = await prisma.auditLog.findMany({
    where: {
      action: "repo.commit",
      entityType: "Repo",
      entityId: repo.id,
      channel: "API_KEY",
      OR: wanted.map((oid) => ({ details: { path: ["commit"], equals: oid } })),
    },
    select: { details: true },
  });
  for (const r of rows) {
    const d = r.details as { commit?: unknown; changed?: unknown; keyName?: unknown } | null;
    if (d && typeof d.commit === "string" && d.changed === true) out.set(d.commit, { keyName: typeof d.keyName === "string" ? d.keyName : "?" });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Lesen (UI und MCP)
// ---------------------------------------------------------------------------

/** Größte Datei, die als Text ausgeliefert wird (Standard für getRepoFile). */
export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_LOG_LIMIT = 100;
export const DIFF_LIMITS = { maxFiles: 300, maxPatchBytes: 2 * 1024 * 1024 };

export type RefsResult = {
  defaultBranch: string;
  /** Repo hat noch keinen Commit. */
  empty: boolean;
  branches: GitRef[];
  tags: GitRef[];
};

export async function listRepoRefs(actor: Actor, repoId: string): Promise<RefsResult> {
  const { repo } = await requireRepo(actor, repoId, "VIEWER");
  const gitDir = repoGitDir(repo.id);
  const refs = (await repoExists(gitDir)) ? await listRefs(gitDir) : [];
  const branches = refs.filter((r) => r.kind === "branch");
  return { defaultBranch: repo.defaultBranch, empty: branches.length === 0, branches, tags: refs.filter((r) => r.kind === "tag") };
}

export type ResolvedRef = {
  /** Wie angefragt (bzw. der Standard-Branch), z. B. `main`, `v1.0` oder eine Commit-Id. */
  ref: string;
  commit: string;
};

/**
 * Revision auflösen: ohne Angabe der Standard-Branch (sonst HEAD bzw. der
 * erste Branch). null = leeres Repo. Unbekannte Revision → NotFoundError.
 */
async function resolveIn(repo: Repo, rawRef: string | null | undefined): Promise<ResolvedRef | null> {
  const gitDir = repoGitDir(repo.id);
  if (!(await repoExists(gitDir))) return null;
  if (rawRef) {
    const ref = assertRevision(rawRef.trim());
    const commit = await resolveCommit(gitDir, ref);
    if (!commit) throw new NotFoundError("Branch, Tag oder Commit nicht gefunden.");
    return { ref, commit };
  }
  const candidates = [repo.defaultBranch, await headBranch(gitDir)];
  for (const c of candidates) {
    if (!c) continue;
    const commit = await resolveCommit(gitDir, c);
    if (commit) return { ref: c, commit };
  }
  const first = (await listRefs(gitDir)).find((r) => r.kind === "branch");
  return first ? { ref: first.name, commit: first.commit } : null;
}

export async function resolveRepoRef(actor: Actor, repoId: string, ref?: string | null): Promise<ResolvedRef | null> {
  const { repo } = await requireRepo(actor, repoId, "VIEWER");
  return resolveIn(repo, ref);
}

export type TreeResult = ResolvedRef & { path: string; entries: TreeEntry[] };

/** Ordnerinhalt zu Ref und Pfad ("" = Wurzel). Leeres Repo → null. Kein Ordner → NotFoundError. */
export async function getRepoTree(actor: Actor, repoId: string, opts: { ref?: string | null; path?: string } = {}): Promise<TreeResult | null> {
  const { repo } = await requireRepo(actor, repoId, "VIEWER");
  const resolved = await resolveIn(repo, opts.ref);
  if (!resolved) return null;
  const p = normalizeRepoPath(opts.path ?? "");
  const gitDir = repoGitDir(repo.id);
  const entry = await statPath(gitDir, resolved.commit, p);
  if (!entry || entry.type !== "tree") throw new NotFoundError("Ordner nicht gefunden.");
  return { ...resolved, path: p, entries: await listTree(gitDir, resolved.commit, p) };
}

export type FileResult = ResolvedRef & {
  path: string;
  oid: string;
  mode: string;
  size: number;
  binary: boolean;
  /** Text gekürzt bzw. wegen Größe nicht geladen. */
  truncated: boolean;
  /** Inhalt als UTF-8-Text; null bei Binärdateien. */
  text: string | null;
};

/**
 * Dateiinhalt zu Ref und Pfad, höchstens `maxBytes` (Standard 1 MB,
 * höchstens 10 MB). Binärdateien liefern `text: null`. Kein Blob →
 * NotFoundError (Ordner, Submodul oder fehlend).
 */
export async function getRepoFile(actor: Actor, repoId: string, opts: { ref?: string | null; path: string; maxBytes?: number }): Promise<FileResult> {
  const { repo } = await requireRepo(actor, repoId, "VIEWER");
  const resolved = await resolveIn(repo, opts.ref);
  if (!resolved) throw new NotFoundError("Repo ist leer.");
  const p = normalizeRepoPath(opts.path);
  if (!p) throw new NotFoundError("Datei nicht gefunden.");
  const gitDir = repoGitDir(repo.id);
  const entry = await statPath(gitDir, resolved.commit, p);
  if (!entry || entry.type !== "blob") throw new NotFoundError("Datei nicht gefunden.");
  const max = Math.min(Math.max(1, opts.maxBytes ?? MAX_FILE_BYTES), 10 * MAX_FILE_BYTES);
  const blob = await readBlob(gitDir, entry.oid, max);
  return {
    ...resolved,
    path: p,
    oid: entry.oid,
    mode: entry.mode,
    size: blob.size,
    binary: blob.binary,
    truncated: blob.truncated,
    text: blob.binary ? null : blob.data.toString("utf8"),
  };
}

/** Rohinhalt einer Datei (Download), höchstens `maxBytes`. */
export async function readRepoFileRaw(actor: Actor, repoId: string, opts: { ref?: string | null; path: string; maxBytes: number }) {
  const { repo } = await requireRepo(actor, repoId, "VIEWER");
  const resolved = await resolveIn(repo, opts.ref);
  if (!resolved) throw new NotFoundError("Repo ist leer.");
  const p = normalizeRepoPath(opts.path);
  const gitDir = repoGitDir(repo.id);
  const entry = p ? await statPath(gitDir, resolved.commit, p) : null;
  if (!entry || entry.type !== "blob") throw new NotFoundError("Datei nicht gefunden.");
  const blob = await readBlob(gitDir, entry.oid, opts.maxBytes);
  return { path: p, data: blob.data, size: blob.size, truncated: blob.truncated, binary: blob.binary };
}

export type LogResult = ResolvedRef & { path: string; commits: CommitInfo[]; page: number; hasMore: boolean };

/** Verlauf, seitenweise (`page` ab 1, `limit` höchstens 100), optional nur für einen Pfad. Leeres Repo → null. */
export async function getRepoLog(
  actor: Actor,
  repoId: string,
  opts: { ref?: string | null; path?: string | null; page?: number; limit?: number } = {},
): Promise<LogResult | null> {
  const { repo } = await requireRepo(actor, repoId, "VIEWER");
  const resolved = await resolveIn(repo, opts.ref);
  if (!resolved) return null;
  const limit = Math.min(Math.max(1, Math.floor(opts.limit ?? 30)), MAX_LOG_LIMIT);
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const p = opts.path ? normalizeRepoPath(opts.path) : "";
  const commits = await log(repoGitDir(repo.id), resolved.commit, { path: p || undefined, skip: (page - 1) * limit, limit: limit + 1 });
  return { ...resolved, path: p, commits: commits.slice(0, limit), page, hasMore: commits.length > limit };
}

export type CommitResult = { commit: CommitInfo; diff: CommitDiff };

/** Commit mit Diff gegen den ersten Elternteil (begrenzt: Dateien, Bytes). */
export async function getRepoCommit(
  actor: Actor,
  repoId: string,
  rev: string,
  limits: { maxFiles?: number; maxPatchBytes?: number } = {},
): Promise<CommitResult> {
  const { repo } = await requireRepo(actor, repoId, "VIEWER");
  if (!isCommitId(rev)) assertRevision(rev);
  const gitDir = repoGitDir(repo.id);
  const oid = (await repoExists(gitDir)) ? await resolveCommit(gitDir, rev) : null;
  if (!oid) throw new NotFoundError("Commit nicht gefunden.");
  const commit = await readCommit(gitDir, oid);
  if (!commit) throw new NotFoundError("Commit nicht gefunden.");
  const diff = await commitDiff(gitDir, oid, commit.parents[0], {
    maxFiles: Math.min(limits.maxFiles ?? DIFF_LIMITS.maxFiles, 1000),
    maxPatchBytes: Math.min(limits.maxPatchBytes ?? DIFF_LIMITS.maxPatchBytes, 10 * 1024 * 1024),
  });
  return { commit, diff };
}

/** Höchstzahl Dateien, die `listRepoAllFiles` liefert (Rest abgeschnitten, `truncated`). */
export const MAX_TREE_FILES = 50_000;

export type AllFilesResult = ResolvedRef & { files: TreeEntry[]; truncated: boolean };

/**
 * Alle Dateien (nur Blobs, rekursiv) zu einem Ref — nur Namen, Größen und
 * Ids, keine Inhalte (z. B. für die Objektliste der ABAP-Ansicht). Leeres
 * Repo → null.
 */
export async function listRepoAllFiles(actor: Actor, repoId: string, opts: { ref?: string | null } = {}): Promise<AllFilesResult | null> {
  const { repo } = await requireRepo(actor, repoId, "VIEWER");
  const resolved = await resolveIn(repo, opts.ref);
  if (!resolved) return null;
  const blobs = (await listAllFiles(repoGitDir(repo.id), resolved.commit)).filter((e) => e.type === "blob");
  return { ...resolved, files: blobs.slice(0, MAX_TREE_FILES), truncated: blobs.length > MAX_TREE_FILES };
}

export type RepoFileContent = { path: string; oid: string; size: number; binary: boolean; truncated: boolean; text: string | null };

/**
 * Mehrere Dateien eines Commits auf einmal (ein git-Prozess für die
 * Inhalte). Fehlende Pfade fehlen im Ergebnis. Dateien über `maxBytes`:
 * mit `skipLarger` ohne Inhalt (`text: null`, `truncated`), sonst gekürzt.
 * Höchstens 5000 Pfade, je Datei höchstens 10 MB.
 */
export async function readRepoFiles(
  actor: Actor,
  repoId: string,
  opts: { ref?: string | null; paths: readonly string[]; maxBytes?: number; skipLarger?: boolean },
): Promise<ResolvedRef & { files: RepoFileContent[] }> {
  const { repo } = await requireRepo(actor, repoId, "VIEWER");
  const resolved = await resolveIn(repo, opts.ref);
  if (!resolved) throw new NotFoundError("Repo ist leer.");
  if (opts.paths.length > 5000) throw new ValidationError("Zu viele Dateien auf einmal.");
  const max = Math.min(Math.max(1, opts.maxBytes ?? MAX_FILE_BYTES), 10 * MAX_FILE_BYTES);
  const gitDir = repoGitDir(repo.id);
  const wanted = opts.paths.map((p) => normalizeRepoPath(p)).filter(Boolean);
  // Je Ordner ein ls-tree (statt aller Pfade als Argumente — Längengrenze der Kommandozeile).
  const folders = new Map<string, Set<string>>();
  for (const p of wanted) {
    const slash = p.lastIndexOf("/");
    const folder = slash < 0 ? "" : p.slice(0, slash);
    const set = folders.get(folder) ?? new Set<string>();
    set.add(p);
    folders.set(folder, set);
  }
  const entries: TreeEntry[] = [];
  for (const [folder, paths] of folders) {
    const dir = folder ? await statPath(gitDir, resolved.commit, folder) : null;
    if (folder && dir?.type !== "tree") continue;
    for (const e of await listTree(gitDir, resolved.commit, folder)) if (e.type === "blob" && paths.has(e.path)) entries.push(e);
  }
  const small = entries.filter((e) => (e.size ?? Infinity) <= max);
  const blobs = await readBlobsBatch(gitDir, [...new Set(small.map((e) => e.oid))]);
  const files: RepoFileContent[] = [];
  for (const e of entries) {
    let data = blobs.get(e.oid) ?? null;
    let truncated = false;
    if (!data) {
      if (opts.skipLarger) {
        files.push({ path: e.path, oid: e.oid, size: e.size ?? 0, binary: false, truncated: true, text: null });
        continue;
      }
      const b = await readBlob(gitDir, e.oid, max);
      data = b.data;
      truncated = b.truncated;
    }
    const binary = looksBinary(data);
    files.push({ path: e.path, oid: e.oid, size: e.size ?? data.length, binary, truncated, text: binary ? null : data.toString("utf8") });
  }
  return { ...resolved, files };
}

/** README im Ordner (README.md bevorzugt), sonst null. */
export function findReadme(entries: readonly TreeEntry[]): TreeEntry | null {
  const files = entries.filter((e) => e.type === "blob" && /^readme(\.[a-z0-9]+)?$/i.test(e.name));
  return files.find((e) => /\.(md|markdown)$/i.test(e.name)) ?? files.find((e) => !e.name.includes(".")) ?? files[0] ?? null;
}
