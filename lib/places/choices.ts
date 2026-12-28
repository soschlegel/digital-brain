/**
 * Daten der Ortswahl (`PlacePicker`) vom Server — einmal je Seite, gefiltert
 * wird danach im Browser. Welche Orte erscheinen, entscheidet ausschließlich
 * lib/access: Schreibziele aus `listWritablePlaces` (EDITOR; archivierte
 * Projekte sind dort nie dabei, Regel 7), Filter aus `listVisibleProjects`
 * (Leserecht, archivierte gekennzeichnet). „Zuletzt benutzt“ kommt aus dem
 * App-Layout (components/places/recent-places.tsx).
 */
import { atLeast, listVisibleProjects, listWritablePlaces, type Actor, type WritableProject } from "@/lib/access";
import type { MoveChoiceProject } from "@/lib/content/move-text";
import { hiddenProjectIds } from "@/lib/navigation/hidden";
import { prisma } from "@/lib/prisma";
import { projectColorOf, type ProjectColor } from "@/lib/projects/colors";
import { projectIconOf, type ProjectIcon } from "@/lib/projects/icons";
import { publiclySharedTopicIds } from "@/lib/shares/service";

import { placeKey, placeValue, type PickerProject, type PlaceFormat } from "./picker";

type Look = { color: ProjectColor; icon: ProjectIcon | null; hidden: boolean };
type SharedPlace = WritableProject["places"][number] & { shared?: boolean };

/** Schreibziele samt Farbe, Symbol, „ausgeblendet“ und „öffentlich geteilt“ (kleine Abfragen). */
async function writableWithLooks(actor: Actor): Promise<Array<Omit<WritableProject, "places"> & { places: SharedPlace[] } & Look>> {
  const [writable, hidden, meta] = await Promise.all([
    listWritablePlaces(actor),
    hiddenProjectIds(actor.userId),
    // Farbe und Symbol stehen nicht in listWritablePlaces.
    prisma.project.findMany({ select: { id: true, color: true, icon: true } }),
  ]);
  const looks = new Map(meta.map((m) => [m.id, m] as const));
  const shared = await publiclySharedTopicIds(writable.flatMap((p) => p.places.map((pl) => pl.topicId)));
  return writable.map((p) => {
    const look = looks.get(p.id) ?? { id: p.id, color: null, icon: null };
    const places = p.places.map((pl) => (pl.topicId && shared.has(pl.topicId) ? { ...pl, shared: true } : pl));
    return { ...p, places, color: projectColorOf(look), icon: projectIconOf(look), hidden: hidden.has(p.id) };
  });
}

/**
 * Verschiebe-Ziele (`MoveForm`): alle Orte mit Schreibrecht samt Farbe, Symbol
 * und „ausgeblendet“; öffentlich geteilte Topics gekennzeichnet, damit die
 * Rückfrage sagt, dass der Inhalt dort öffentlich wird.
 */
export async function listMoveChoices(actor: Actor): Promise<MoveChoiceProject[]> {
  const projects = await writableWithLooks(actor);
  return projects.map((p) => ({
    id: p.id,
    name: p.name,
    slug: p.slug,
    places: p.places.map((pl) => ({ topicId: pl.topicId, topicName: pl.topicName, ...(pl.shared ? { shared: true } : {}) })),
    color: p.color,
    icon: p.icon,
    hidden: p.hidden,
  }));
}

/**
 * Schreibziele (Schnellnotiz, Teilen-Ziel, Übernahme aus Posteingang und
 * Transfer): Orte mit EDITOR, Werte im Format des jeweiligen Formulars;
 * öffentlich geteilte Topics gekennzeichnet (Hinweis der Ortswahl).
 */
export async function loadWritableChoices(actor: Actor, format: PlaceFormat, opts: { exclude?: { projectId: string; topicId: string | null } } = {}): Promise<PickerProject[]> {
  const skip = opts.exclude ? placeKey(opts.exclude.projectId, opts.exclude.topicId) : null;
  const out: PickerProject[] = [];
  for (const p of await writableWithLooks(actor)) {
    const places = p.places.filter((pl) => placeKey(p.id, pl.topicId) !== skip);
    const direct = places.some((pl) => pl.topicId === null);
    const topics = places.filter((pl) => pl.topicId !== null).map((pl) => ({ id: pl.topicId!, name: pl.topicName ?? "", value: placeValue(format, p.id, pl.topicId), ...(pl.shared ? { shared: true } : {}) }));
    if (!direct && topics.length === 0) continue;
    out.push({
      id: p.id,
      name: p.name,
      color: p.color,
      icon: p.icon,
      hidden: p.hidden,
      // listWritablePlaces kennt keine archivierten Projekte (Regel 7) — als Ziel nie wählbar.
      archived: false,
      direct: direct ? placeValue(format, p.id, null) : null,
      topics,
    });
  }
  return out;
}

/**
 * Lesbare Orte für Filter (Suche): Topics nur sichtbare. Archivierte bleiben
 * wählbar (gekennzeichnet). `value`: `p:<projektId>` (ganzes Projekt samt
 * sichtbarer Topics) bzw. `<projektId>:<topicId>` — wie die Felder der Suche.
 */
export async function loadReadableChoices(actor: Actor): Promise<PickerProject[]> {
  const [views, hidden] = await Promise.all([listVisibleProjects(actor), hiddenProjectIds(actor.userId)]);
  return views.map((v) => ({
    id: v.project.id,
    name: v.project.name,
    color: projectColorOf(v.project),
    icon: projectIconOf(v.project),
    hidden: hidden.has(v.project.id),
    archived: v.archived,
    direct: atLeast(v.role, "VIEWER") || v.topics.length > 0 ? `p:${v.project.id}` : null,
    // Archivierte Topics (Regel 7a) bleiben als Filter wählbar, gekennzeichnet; als Schreibziel fehlen sie (listWritablePlaces).
    topics: v.topics.map((t) => ({ id: t.id, name: t.archivedAt ? `${t.name} (archiviert)` : t.name, value: `${v.project.id}:${t.id}` })),
  }));
}

/**
 * Lesbare Orte als Ziel einer Verknüpfung (Aufgabe → Projekt/Topic), Werte im
 * Format `pipe`. Anders als beim Filter der Suche ist das Projekt selbst nur
 * mit Leserecht dort wählbar; schon verknüpfte (`exclude`) fehlen.
 */
export async function loadLinkChoices(actor: Actor, exclude: ReadonlyArray<{ projectId: string; topicId: string | null }>): Promise<PickerProject[]> {
  const [views, hidden] = await Promise.all([listVisibleProjects(actor), hiddenProjectIds(actor.userId)]);
  const skip = new Set(exclude.map((e) => placeKey(e.projectId, e.topicId)));
  return views
    .map((v) => ({
      id: v.project.id,
      name: v.project.name,
      color: projectColorOf(v.project),
      icon: projectIconOf(v.project),
      hidden: hidden.has(v.project.id),
      archived: v.archived,
      direct: atLeast(v.role, "VIEWER") && !skip.has(placeKey(v.project.id, null)) ? placeValue("pipe", v.project.id, null) : null,
      topics: v.topics
        .filter((t) => !skip.has(placeKey(v.project.id, t.id)))
        .map((t) => ({ id: t.id, name: t.archivedAt ? `${t.name} (archiviert)` : t.name, value: placeValue("pipe", v.project.id, t.id) })),
    }))
    .filter((p) => p.direct !== null || p.topics.length > 0);
}
