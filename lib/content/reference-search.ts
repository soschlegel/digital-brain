/**
 * Auswahl „Verweis einfügen“ im Notiz-Editor: Titel-/Namenssuche über
 * Notizen, Dateien, Links (Bookmark) und Grafiken — nur, was der Akteur
 * lesen darf (readableWhere aus lib/access). Reihenfolge: zuerst derselbe
 * Ort (Projekt bzw. Topic der Notiz), dann dasselbe Projekt, dann alle
 * anderen lesbaren Projekte; innerhalb zuletzt geänderte zuerst.
 * Reine Datenbanksuche (ILIKE), keine Einbettung.
 */
import { z } from "zod";

import { readableWhere, type Actor } from "@/lib/access";
import { prisma } from "@/lib/prisma";

import { previewKind } from "./mime";
import { REFERENCE_HITS_MAX, referenceHref, type ReferenceType } from "./reference-parse";

export type ReferenceCandidate = {
  type: ReferenceType;
  id: string;
  title: string;
  /** Projekt bzw. „Projekt · Topic“. */
  place: string;
  /** 0 = derselbe Ort, 1 = dasselbe Projekt, 2 = anderes Projekt. */
  rank: 0 | 1 | 2;
  /** Stabile Adresse (/verweis/…). */
  href: string;
  /** Nur Dateien: Art für Symbol und Einbetten (Bild). */
  fileKind?: string;
  updatedAt: Date;
};

const input = z.object({
  query: z.string().trim().max(200).default(""),
  projectId: z.string().min(1).max(100).nullish(),
  topicId: z.string().min(1).max(100).nullish(),
  types: z.array(z.enum(["NOTE", "FILE", "BOOKMARK", "DIAGRAM"])).min(1).max(4).default(["NOTE", "FILE", "BOOKMARK", "DIAGRAM"]),
  excludeNoteId: z.string().min(1).max(100).nullish(),
  limit: z.number().int().min(1).max(50).default(REFERENCE_HITS_MAX),
});

export type ReferenceSearchInput = z.input<typeof input>;

const PLACE = { projectId: true, topicId: true, updatedAt: true, project: { select: { name: true } }, topic: { select: { name: true } } } as const;

type Row = { id: string; title: string; projectId: string; topicId: string | null; updatedAt: Date; project: { name: string }; topic: { name: string } | null; fileKind?: string };

export async function searchReferenceTargets(actor: Actor, raw: ReferenceSearchInput): Promise<ReferenceCandidate[]> {
  const a = input.parse(raw);
  const readable = await readableWhere(actor);
  const q = a.query;
  const contains = (field: string) => (q ? { [field]: { contains: q, mode: "insensitive" as const } } : {});
  // Je Art: im Projekt zuerst (damit Treffer am Ort nicht von anderen verdrängt werden), dann der Rest.
  const scopes: Array<Record<string, unknown>> = a.projectId ? [{ projectId: a.projectId }, { projectId: { not: a.projectId } }] : [{}];
  const take = a.limit;

  async function each(fetch: (scope: Record<string, unknown>) => Promise<Row[]>): Promise<Row[]> {
    const out: Row[] = [];
    for (const scope of scopes) {
      if (out.length >= take) break;
      out.push(...(await fetch(scope)));
    }
    return out;
  }

  const jobs: Array<Promise<Array<Row & { type: ReferenceType }>>> = [];
  if (a.types.includes("NOTE")) {
    jobs.push(
      each(async (scope) =>
        (
          await prisma.note.findMany({
            where: { AND: [readable, contains("title"), scope, ...(a.excludeNoteId ? [{ id: { not: a.excludeNoteId } }] : [])] },
            orderBy: { updatedAt: "desc" },
            take,
            select: { id: true, title: true, ...PLACE },
          })
        ).map((n) => ({ ...n })),
      ).then((rows) => rows.map((r) => ({ ...r, type: "NOTE" as const }))),
    );
  }
  if (a.types.includes("FILE")) {
    jobs.push(
      each(async (scope) =>
        (
          await prisma.fileEntry.findMany({
            where: { AND: [readable, contains("name"), scope] },
            orderBy: { updatedAt: "desc" },
            take,
            select: { id: true, name: true, mimeType: true, ...PLACE },
          })
        ).map(({ name, mimeType, ...f }) => ({ ...f, title: name, fileKind: previewKind(name, mimeType) })),
      ).then((rows) => rows.map((r) => ({ ...r, type: "FILE" as const }))),
    );
  }
  if (a.types.includes("BOOKMARK")) {
    jobs.push(
      each(async (scope) =>
        prisma.bookmark.findMany({
          where: { AND: [readable, q ? { OR: [contains("title"), contains("url")] } : {}, scope] },
          orderBy: { updatedAt: "desc" },
          take,
          select: { id: true, title: true, ...PLACE },
        }),
      ).then((rows) => rows.map((r) => ({ ...r, type: "BOOKMARK" as const }))),
    );
  }
  if (a.types.includes("DIAGRAM")) {
    jobs.push(
      each(async (scope) =>
        prisma.diagram.findMany({
          where: { AND: [readable, contains("title"), scope] },
          orderBy: { updatedAt: "desc" },
          take,
          select: { id: true, title: true, ...PLACE },
        }),
      ).then((rows) => rows.map((r) => ({ ...r, type: "DIAGRAM" as const }))),
    );
  }
  const all = (await Promise.all(jobs)).flat();
  const rankOf = (r: Row): 0 | 1 | 2 =>
    a.projectId && r.projectId === a.projectId ? (r.topicId === (a.topicId ?? null) ? 0 : 1) : 2;
  return all
    .map((r) => ({
      type: r.type,
      id: r.id,
      title: r.title,
      place: r.topic ? `${r.project.name} · ${r.topic.name}` : r.project.name,
      rank: rankOf(r),
      href: referenceHref({ type: r.type, id: r.id }),
      ...(r.fileKind ? { fileKind: r.fileKind } : {}),
      updatedAt: r.updatedAt,
    }))
    .sort((x, y) => x.rank - y.rank || y.updatedAt.getTime() - x.updatedAt.getTime())
    .slice(0, a.limit);
}
