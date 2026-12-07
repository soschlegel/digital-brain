/**
 * Titelsuche des Schnellwechslers (docs/komponenten/rag-suche.md#schnellwechsler):
 * Notizen, Dateien, Links, Grafiken und Repos, deren Titel bzw. Name die
 * Eingabe enthält — nur, was die Person lesen darf (`readableWhere` aus
 * lib/access). Bewusst einfach und billig: je Art EINE Abfrage
 * `ILIKE '%…%'` (Trigramm-Index aus der Migration
 * 20261220100000_einstellungen_navigation) mit kleiner Grenze, kein
 * Einbettungsmodell, keine Volltextsuche — die bleibt der letzten Zeile
 * („Volltextsuche nach …“) vorbehalten.
 *
 * Nur für Web-Sitzungen: API-Keys bekommen nichts (sie haben die MCP-Suche).
 */
import { z } from "zod";

import { readableWhere, type Actor } from "@/lib/access";
import { bookmarkHref, contentBase, diagramHref, fileHref, noteHref } from "@/lib/content/links";
import { AccessDeniedError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { projectColorOf, type ProjectColor } from "@/lib/projects/colors";
import { projectIconOf, type ProjectIcon } from "@/lib/projects/icons";

import { likeEscape } from "./switcher";

export const QUICK_TYPES = ["NOTE", "FILE", "BOOKMARK", "DIAGRAM", "REPO"] as const;
export type QuickType = (typeof QUICK_TYPES)[number];

export type QuickHit = {
  type: QuickType;
  id: string;
  title: string;
  /** „Projekt“ bzw. „Projekt › Topic“. */
  place: string;
  href: string;
  color: ProjectColor;
  icon: ProjectIcon | null;
};

export const quickSwitchInput = z.object({
  q: z.string().trim().min(2, "Mindestens zwei Zeichen.").max(100),
});

/** Treffer je Art; insgesamt also höchstens 5 × PER_TYPE. */
export const PER_TYPE = 4;

const PLACE = { project: { select: { slug: true, name: true, color: true, icon: true, id: true } }, topic: { select: { slug: true, name: true } } } as const;

type Placed = { id: string; project: { id: string; slug: string; name: string; color: string | null; icon: string | null }; topic: { slug: string; name: string } | null };

function hit(type: QuickType, r: Placed, title: string, href: string): QuickHit {
  return {
    type,
    id: r.id,
    title,
    place: r.topic ? `${r.project.name} › ${r.topic.name}` : r.project.name,
    href,
    color: projectColorOf(r.project),
    icon: projectIconOf(r.project),
  };
}

export async function quickSwitchSearch(actor: Actor, raw: unknown): Promise<QuickHit[]> {
  if (actor.kind !== "session") throw new AccessDeniedError();
  const { q } = quickSwitchInput.parse(raw);
  const readable = await readableWhere(actor);
  // Prisma setzt `contains` als ILIKE '%…%' um und maskiert % und _ selbst nicht.
  const like = (field: string) => ({ [field]: { contains: likeEscape(q), mode: "insensitive" as const } });
  const base = (field: string) => ({ AND: [readable, like(field)] });
  const order = { updatedAt: "desc" as const };
  const placeOf = (r: Placed) => ({ projectSlug: r.project.slug, topicSlug: r.topic?.slug ?? null });

  const [notes, files, bookmarks, diagrams, repos] = await Promise.all([
    prisma.note.findMany({ where: base("title"), orderBy: order, take: PER_TYPE, select: { id: true, title: true, ...PLACE } }),
    prisma.fileEntry.findMany({ where: base("name"), orderBy: order, take: PER_TYPE, select: { id: true, name: true, ...PLACE } }),
    prisma.bookmark.findMany({ where: base("title"), orderBy: order, take: PER_TYPE, select: { id: true, title: true, ...PLACE } }),
    prisma.diagram.findMany({ where: base("title"), orderBy: order, take: PER_TYPE, select: { id: true, title: true, ...PLACE } }),
    prisma.repo.findMany({ where: base("name"), orderBy: order, take: PER_TYPE, select: { id: true, name: true, slug: true, ...PLACE } }),
  ]);
  return [
    ...notes.map((r) => hit("NOTE", r, r.title, noteHref(placeOf(r), r.id))),
    ...files.map((r) => hit("FILE", r, r.name, fileHref(placeOf(r), r.id))),
    ...bookmarks.map((r) => hit("BOOKMARK", r, r.title || "(ohne Titel)", bookmarkHref(placeOf(r), r.id))),
    ...diagrams.map((r) => hit("DIAGRAM", r, r.title, diagramHref(placeOf(r), r.id))),
    ...repos.map((r) => hit("REPO", r, r.name, `${contentBase(placeOf(r))}/repos/${encodeURIComponent(r.slug)}`)),
  ];
}
