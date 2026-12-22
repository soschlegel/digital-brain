/**
 * Titelsuche des Schnellwechslers (docs/komponenten/rag-suche.md#schnellwechsler):
 * Notizen, Dateien, Links, Grafiken und Repos, deren Titel bzw. Name die
 * Eingabe enthält, dazu passende Stichworte (lib/tags) — nur, was die Person lesen darf (`readableWhere` aus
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
import { tagHref } from "@/lib/tags/normalize";
import { listVisibleTags } from "@/lib/tags/service";

import { hiddenProjectIds } from "./hidden";
import { demoteQuiet, likeEscape } from "./switcher";

export const QUICK_TYPES = ["NOTE", "FILE", "BOOKMARK", "DIAGRAM", "REPO", "TAG"] as const;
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
  /** „archiviert“ bzw. „ausgeblendet“ (nur für mich) — Treffer stehen dann hinten. */
  mark: string | null;
};

export const quickSwitchInput = z.object({
  q: z.string().trim().min(2, "Mindestens zwei Zeichen.").max(100),
});

/** Treffer je Art (auch Stichworte); insgesamt also höchstens 6 × PER_TYPE. */
export const PER_TYPE = 4;

const PLACE = { project: { select: { slug: true, name: true, color: true, icon: true, id: true, archivedAt: true } }, topic: { select: { slug: true, name: true, archivedAt: true } } } as const;

type Placed = {
  id: string;
  /** Nur Notizen und Links: einzeln archiviert (Regel 7b). */
  archivedAt?: Date | null;
  project: { id: string; slug: string; name: string; color: string | null; icon: string | null; archivedAt: Date | null };
  topic: { slug: string; name: string; archivedAt: Date | null } | null;
};

function hit(type: QuickType, r: Placed, title: string, href: string, hidden: ReadonlySet<string>): QuickHit {
  return {
    type,
    id: r.id,
    title,
    place: r.topic ? `${r.project.name} › ${r.topic.name}` : r.project.name,
    href,
    color: projectColorOf(r.project),
    icon: projectIconOf(r.project),
    // Archiv von Projekt, Topic (Regel 7a) oder Eintrag (7b) gleich behandelt: gekennzeichnet und hinten.
    mark: r.project.archivedAt || r.topic?.archivedAt || r.archivedAt ? "archiviert" : hidden.has(r.project.id) ? "ausgeblendet" : null,
  };
}

export async function quickSwitchSearch(actor: Actor, raw: unknown): Promise<QuickHit[]> {
  if (actor.kind !== "session") throw new AccessDeniedError();
  const { q } = quickSwitchInput.parse(raw);
  const [readable, hidden] = await Promise.all([readableWhere(actor), hiddenProjectIds(actor.userId)]);
  // Prisma setzt `contains` als ILIKE '%…%' um und maskiert % und _ selbst nicht.
  const like = (field: string) => ({ [field]: { contains: likeEscape(q), mode: "insensitive" as const } });
  const base = (field: string) => ({ AND: [readable, like(field)] });
  const order = { updatedAt: "desc" as const };
  // Einzeln archivierte zuletzt, damit sie die wenigen Plätze je Art nicht belegen.
  const entryOrder = [{ archivedAt: { sort: "asc" as const, nulls: "first" as const } }, order];
  const placeOf = (r: Placed) => ({ projectSlug: r.project.slug, topicSlug: r.topic?.slug ?? null });

  const [notes, files, bookmarks, diagrams, repos, tags] = await Promise.all([
    prisma.note.findMany({ where: base("title"), orderBy: entryOrder, take: PER_TYPE, select: { id: true, title: true, archivedAt: true, ...PLACE } }),
    prisma.fileEntry.findMany({ where: base("name"), orderBy: order, take: PER_TYPE, select: { id: true, name: true, ...PLACE } }),
    prisma.bookmark.findMany({ where: base("title"), orderBy: entryOrder, take: PER_TYPE, select: { id: true, title: true, archivedAt: true, ...PLACE } }),
    prisma.diagram.findMany({ where: base("title"), orderBy: order, take: PER_TYPE, select: { id: true, title: true, ...PLACE } }),
    prisma.repo.findMany({ where: base("name"), orderBy: order, take: PER_TYPE, select: { id: true, name: true, slug: true, ...PLACE } }),
    // Stichworte nur über lesbare Quellen (lib/tags, Lesefilter aus lib/access).
    listVisibleTags(actor, { query: q, limit: PER_TYPE }),
  ]);
  const all = [
    ...notes.map((r) => hit("NOTE", r, r.title, noteHref(placeOf(r), r.id), hidden)),
    ...files.map((r) => hit("FILE", r, r.name, fileHref(placeOf(r), r.id), hidden)),
    ...bookmarks.map((r) => hit("BOOKMARK", r, r.title || "(ohne Titel)", bookmarkHref(placeOf(r), r.id), hidden)),
    ...diagrams.map((r) => hit("DIAGRAM", r, r.title, diagramHref(placeOf(r), r.id), hidden)),
    ...repos.map((r) => hit("REPO", r, r.name, `${contentBase(placeOf(r))}/repos/${encodeURIComponent(r.slug)}`, hidden)),
  ];
  const tagHits: QuickHit[] = tags.map((t) => ({
    type: "TAG",
    id: t.key,
    title: t.name,
    place: t.count === 1 ? "1 Eintrag" : `${t.count} Einträge`,
    href: tagHref(t.key),
    color: "graublau",
    icon: null,
    mark: null,
  }));
  // Ausgeblendete und archivierte Orte nachrangig (gekennzeichnet).
  return [...tagHits, ...demoteQuiet(all, (h) => h.mark !== null)];
}
