/**
 * Export eines Projekts oder Topics als ZIP — Plan, Grenzen, AuditLog.
 * Beschreibung: docs/komponenten/export.md.
 *
 * Rechte ausschließlich über lib/access: nur Web-Sitzung
 * (requireExportAccess), Ort ab VIEWER (requireProjectView bzw.
 * requireContentRole), und jede Inhaltsabfrage ist zusätzlich mit
 * readableWhere gefiltert — exportiert wird nie mehr, als die Person lesen
 * darf. Der Plan enthält nur Metadaten (Titel, Größen, Pfade); Inhalte lädt
 * erst das Archiv (archive.ts) Stück für Stück.
 */
import type { Prisma } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { atLeast, readableWhere, requireContentRole, requireExportAccess, requireProjectView, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { referenceOrigins } from "@/lib/content/references";
import { formatBytes } from "@/lib/content/storage";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { gitUrlPath } from "@/lib/git/links";
import { prisma } from "@/lib/prisma";
import { tagsOfSources } from "@/lib/tags/service";

import { ZipPathAllocator } from "./names";
import type { ExportPlace, ExportPlan } from "./types";

/** Obergrenzen (großzügig): Gesamtgröße der Inhalte vor dem Komprimieren und Zahl der Einträge. */
export const EXPORT_MAX_BYTES = 20 * 1024 ** 3;
export const EXPORT_MAX_ENTRIES = 100_000;

export type ExportLimits = { maxBytes: number; maxEntries: number };
const DEFAULT_LIMITS: ExportLimits = { maxBytes: EXPORT_MAX_BYTES, maxEntries: EXPORT_MAX_ENTRIES };

const id = z.string().min(1).max(100);
export const exportInputSchema = z.object({
  projectId: id,
  topicId: id.nullish(),
});
export type ExportInput = z.infer<typeof exportInputSchema>;

export type PlanOptions = {
  /** Öffentliche Adresse der App für Clone-Adressen (Rückfall: AUTH_URL). */
  baseUrl?: string;
  now?: Date;
};

const berlinDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" });

/** Download-Name `digital-brain-<kurzname>-<JJJJ-MM-TT>.zip` (Kurznamen sind schon a–z, 0–9, „-“). */
export function exportFileName(slug: string, now: Date): string {
  const safe = slug.replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "export";
  return `digital-brain-${safe}-${berlinDate.format(now)}.zip`;
}

function baseUrlOf(opts: PlanOptions): string {
  const raw = process.env.AUTH_URL || opts.baseUrl || "http://localhost";
  return raw.replace(/\/+$/, "");
}

async function sumBytes(table: "Note" | "Diagram" | "TaskRemark", column: "content" | "previewPng", ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  // Tabellen-/Spaltennamen sind feste Werte (kein Nutzereingang); Ids als Parameter.
  const rows = await prisma.$queryRawUnsafe<Array<{ bytes: bigint | null }>>(
    `SELECT COALESCE(SUM(octet_length("${column}")), 0)::bigint AS bytes FROM "${table}" WHERE id = ANY($1::text[])`,
    ids,
  );
  return Number(rows[0]?.bytes ?? 0);
}

/**
 * Plan des Exports: welche Orte, welche Inhalte, welche Pfade im ZIP, wie
 * groß. Wirft NotFoundError (Ort unsichtbar) bzw. AccessDeniedError (API-Key).
 */
export async function buildExportPlan(actor: Actor, rawInput: ExportInput, opts: PlanOptions = {}): Promise<ExportPlan> {
  requireExportAccess(actor);
  const input = exportInputSchema.parse(rawInput);
  const now = opts.now ?? new Date();

  type PlaceSeed = { topicId: string | null; name: string; slug: string; description: string; archived?: boolean };
  let seeds: PlaceSeed[];
  let project: { id: string; slug: string; name: string; description: string };
  let topic: { id: string; slug: string; name: string } | null = null;
  let rootOmitted = false;

  if (input.topicId) {
    await requireContentRole(actor, { projectId: input.projectId, topicId: input.topicId }, "VIEWER");
    const t = await prisma.topic.findFirst({ where: { id: input.topicId, projectId: input.projectId }, include: { project: true } });
    if (!t) throw new NotFoundError("Topic nicht gefunden.");
    project = t.project;
    topic = { id: t.id, slug: t.slug, name: t.name };
    seeds = [{ topicId: t.id, name: t.name, slug: t.slug, description: t.description, archived: t.archivedAt !== null }];
  } else {
    const view = await requireProjectView(actor, input.projectId);
    project = view.project;
    seeds = [];
    if (atLeast(view.role, "VIEWER")) seeds.push({ topicId: null, name: project.name, slug: project.slug, description: project.description });
    else rootOmitted = true;
    for (const t of view.topics) {
      if (atLeast(view.topicRoles.get(t.id) ?? "NONE", "VIEWER")) seeds.push({ topicId: t.id, name: t.name, slug: t.slug, description: t.description, archived: t.archivedAt !== null });
    }
  }

  // Doppelte Sicherung: Ort UND Lesefilter aus lib/access.
  const readable = await readableWhere(actor, { projectId: project.id });
  const contentWhere: Record<string, unknown> = seeds.length
    ? { AND: [readable, { projectId: project.id, OR: seeds.map((s) => ({ topicId: s.topicId })) }] }
    : { id: "__none__" };

  const userName = { select: { name: true } } as const;
  const [notes, files, diagrams, previews, bookmarks, repos, tasks, remarks] = await Promise.all([
    prisma.note.findMany({
      where: contentWhere as Prisma.NoteWhereInput,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, topicId: true, title: true, version: true, checklist: true, archivedAt: true, createdAt: true, updatedAt: true, createdBy: userName, updatedBy: userName },
    }),
    prisma.fileEntry.findMany({
      where: contentWhere as Prisma.FileEntryWhereInput,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, topicId: true, name: true, folder: true, size: true, sha256: true, updatedAt: true },
    }),
    prisma.diagram.findMany({
      where: contentWhere as Prisma.DiagramWhereInput,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, topicId: true, title: true, kind: true, version: true, updatedAt: true },
    }),
    prisma.diagram.findMany({ where: { AND: [contentWhere as Prisma.DiagramWhereInput, { previewPng: { not: null } }] }, select: { id: true } }),
    prisma.bookmark.findMany({
      where: contentWhere as Prisma.BookmarkWhereInput,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, topicId: true, url: true, title: true, description: true, archivedAt: true, createdAt: true, updatedAt: true, createdBy: userName },
    }),
    prisma.repo.findMany({
      where: contentWhere as Prisma.RepoWhereInput,
      orderBy: { name: "asc" },
      select: { topicId: true, name: true, slug: true, kind: true, description: true, defaultBranch: true, remoteUrl: true },
    }),
    prisma.task.findMany({
      where: { note: contentWhere as Prisma.NoteWhereInput },
      orderBy: [{ note: { title: "asc" } }, { position: "asc" }],
      select: { id: true, noteId: true, text: true, done: true, dueDate: true, dueTime: true, mentions: true, note: { select: { topicId: true } } },
    }),
    prisma.taskRemark.findMany({
      where: { note: contentWhere as Prisma.NoteWhereInput },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, note: { select: { topicId: true } } },
    }),
  ]);

  // Stichworte (lib/tags) der lesbaren Notizen, Links und Dateien — die Zeilen oben sind schon gefiltert.
  const [noteTags, bookmarkTags, fileTags] = await Promise.all([
    tagsOfSources(
      "NOTE",
      notes.map((n) => n.id),
    ),
    tagsOfSources(
      "BOOKMARK",
      bookmarks.map((b) => b.id),
    ),
    tagsOfSources(
      "FILE",
      files.map((f) => f.id),
    ),
  ]);
  const names = (list: Array<{ name: string }> | undefined) => (list ?? []).map((t) => t.name);

  const alloc = new ZipPathAllocator();
  alloc.reserve("", "README.md");
  const base = baseUrlOf(opts);
  const withPreview = new Set(previews.map((p) => p.id));

  const places: ExportPlace[] = seeds.map((s) => {
    // Projekt-Wurzel bzw. Topic-Export: Wurzel des ZIP; Topics im Projekt-Export: topics/<kurzname>.
    const dir = s.topicId && !topic ? alloc.dir(alloc.reserveDir("", "topics"), s.slug, "topic") : "";
    const here = <T extends { topicId: string | null }>(rows: T[]) => rows.filter((r) => r.topicId === s.topicId);
    const notesDir = alloc.reserveDir(dir, "notizen");
    const filesDir = alloc.reserveDir(dir, "dateien");
    const diagramsDir = alloc.reserveDir(dir, "grafiken");
    const placeBookmarks = here(bookmarks);
    const placeFiles = here(files);
    const placeRepos = here(repos);
    const placeTasks = tasks.filter((t) => t.note.topicId === s.topicId);
    const remarkIds = remarks.filter((r) => r.note.topicId === s.topicId).map((r) => r.id);
    return {
      topicId: s.topicId,
      name: s.name,
      slug: s.slug,
      description: s.description,
      dir,
      ...(s.archived ? { archived: true } : {}),
      notes: here(notes).map((n) => ({
        id: n.id,
        title: n.title,
        version: n.version,
        createdAt: n.createdAt,
        updatedAt: n.updatedAt,
        author: n.createdBy?.name ?? null,
        editor: n.updatedBy?.name ?? null,
        checklist: n.checklist,
        ...(n.archivedAt ? { archived: true } : {}),
        tags: names(noteTags.get(n.id)),
        path: alloc.file(notesDir, n.title, ".md", "Notiz"),
      })),
      files: placeFiles.map((f) => ({
        id: f.id,
        name: f.name,
        folder: f.folder,
        size: f.size,
        sha256: f.sha256,
        updatedAt: f.updatedAt,
        tags: names(fileTags.get(f.id)),
        path: alloc.fileFromName(alloc.dirPath(filesDir, f.folder), f.name),
      })),
      diagrams: here(diagrams).map((d) => {
        const ext = d.kind === "MERMAID" ? ".mmd" : ".excalidraw";
        const names = alloc.stem(diagramsDir, d.title, [ext, ".png"], "Grafik");
        return { id: d.id, title: d.title, kind: d.kind, version: d.version, updatedAt: d.updatedAt, path: names[ext], previewPath: withPreview.has(d.id) ? names[".png"] : null };
      }),
      bookmarks: placeBookmarks.map((b) => ({
        id: b.id,
        url: b.url,
        title: b.title,
        description: b.description,
        createdAt: b.createdAt,
        updatedAt: b.updatedAt,
        author: b.createdBy?.name ?? null,
        tags: names(bookmarkTags.get(b.id)),
        ...(b.archivedAt ? { archived: true } : {}),
      })),
      tasks: placeTasks.map((t) => ({ id: t.id, noteId: t.noteId, text: t.text, done: t.done, dueDate: t.dueDate, dueTime: t.dueTime, mentions: t.mentions })),
      remarkIds,
      repos: placeRepos.map((r) => ({
        name: r.name,
        slug: r.slug,
        kind: r.kind,
        description: r.description,
        defaultBranch: r.defaultBranch,
        cloneUrl: `${base}${gitUrlPath(project.slug, r.slug)}`,
        remoteUrl: r.remoteUrl,
      })),
      linksMd: placeBookmarks.length ? alloc.reserve(dir, "links.md") : null,
      linksJson: placeBookmarks.length ? alloc.reserve(dir, "links.json") : null,
      filesJson: placeFiles.some((f) => fileTags.get(f.id)?.length) ? alloc.reserve(dir, "dateien.json") : null,
      // Auch nur mit verwaisten Anmerkungen: Sie stehen sonst nirgends im Export.
      tasksMd: placeTasks.length || remarkIds.length ? alloc.reserve(dir, "aufgaben.md") : null,
      reposMd: placeRepos.length ? alloc.reserve(dir, "repos.md") : null,
    };
  });

  const [noteBytes, diagramBytes, previewBytes, remarkBytes] = await Promise.all([
    sumBytes("Note", "content", notes.map((n) => n.id)),
    sumBytes("Diagram", "content", diagrams.map((d) => d.id)),
    sumBytes("Diagram", "previewPng", [...withPreview]),
    sumBytes("TaskRemark", "content", remarks.map((r) => r.id)),
  ]);
  const fileBytes = files.reduce((n, f) => n + f.size, 0);
  const fixed = places.reduce((n, p) => n + [p.filesJson, p.linksMd, p.linksJson, p.tasksMd, p.reposMd].filter(Boolean).length, 1);

  return {
    scope: topic ? "topic" : "project",
    project: { id: project.id, slug: project.slug, name: project.name },
    topic,
    createdAt: now,
    fileName: exportFileName(topic ? `${project.slug}-${topic.slug}` : project.slug, now),
    places,
    counts: {
      notes: notes.length,
      files: files.length,
      bookmarks: bookmarks.length,
      diagrams: diagrams.length,
      tasks: tasks.length,
      repos: repos.length,
      topics: places.filter((p) => p.topicId).length,
    },
    estimatedBytes: noteBytes + diagramBytes + previewBytes + remarkBytes + fileBytes,
    entries: notes.length + files.length + diagrams.length + withPreview.size + fixed,
    rootOmitted,
    origins: referenceOrigins(),
  };
}

/** Meldung, wenn der Export die Grenzen überschreitet; sonst null. */
export function limitProblem(plan: Pick<ExportPlan, "estimatedBytes" | "entries" | "scope">, limits: ExportLimits = DEFAULT_LIMITS): string | null {
  const hint = plan.scope === "project" ? " Exportiere die Topics bitte einzeln." : "";
  if (plan.estimatedBytes > limits.maxBytes) {
    return `Der Export wäre etwa ${formatBytes(plan.estimatedBytes)} groß (höchstens ${formatBytes(limits.maxBytes)}).${hint}`;
  }
  if (plan.entries > limits.maxEntries) {
    return `Der Export hätte ${plan.entries.toLocaleString("de-DE")} Einträge (höchstens ${limits.maxEntries.toLocaleString("de-DE")}).${hint}`;
  }
  return null;
}

export type ExportSummary = {
  scope: "project" | "topic";
  name: string;
  fileName: string;
  counts: ExportPlan["counts"];
  estimatedBytes: number;
  estimatedSize: string;
  entries: number;
  rootOmitted: boolean;
  /** Grund, warum der Export nicht startet (zu groß), sonst null. */
  problem: string | null;
};

/** Übersicht vor dem Start (Zahlen, Größe, Grenzen) — ohne AuditLog. */
export async function exportSummary(actor: Actor, input: ExportInput, opts: PlanOptions & { limits?: ExportLimits } = {}): Promise<ExportSummary> {
  const plan = await buildExportPlan(actor, input, opts);
  return {
    scope: plan.scope,
    name: plan.topic?.name ?? plan.project.name,
    fileName: plan.fileName,
    counts: plan.counts,
    estimatedBytes: plan.estimatedBytes,
    estimatedSize: formatBytes(plan.estimatedBytes),
    entries: plan.entries,
    rootOmitted: plan.rootOmitted,
    problem: limitProblem(plan, opts.limits),
  };
}

/**
 * Export starten: Plan bauen, Grenzen prüfen (ValidationError mit
 * verständlicher Meldung), AuditLog schreiben. Das Archiv erzeugt danach
 * createExportArchive (archive.ts).
 */
export async function startExport(actor: Actor, input: ExportInput, opts: PlanOptions & { limits?: ExportLimits } = {}): Promise<ExportPlan> {
  const plan = await buildExportPlan(actor, input, opts);
  const problem = limitProblem(plan, opts.limits);
  if (problem) throw new ValidationError(problem);
  await audit({
    actor,
    action: "export.create",
    entityType: plan.topic ? "Topic" : "Project",
    entityId: plan.topic?.id ?? plan.project.id,
    projectId: plan.project.id,
    topicId: plan.topic?.id ?? null,
    details: { ...plan.counts, estimatedBytes: plan.estimatedBytes, entries: plan.entries, fileName: plan.fileName },
  });
  return plan;
}
