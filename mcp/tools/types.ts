/**
 * Schnittstelle einer Werkzeuggruppe. Neue Gruppe = neue Datei unter
 * mcp/tools/, die ein `ToolGroup` exportiert, plus eine Zeile in
 * `TOOL_GROUPS` (mcp/tools/index.ts).
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { atLeast } from "@/lib/access";
import type { ListPlaces, PlacesPage } from "@/lib/content/list-places";

import type { PlaceProject, ToolContext } from "../context";

export type ToolGroup = {
  /** Kurzname der Gruppe (nur für Doku und Tests). */
  name: string;
  /**
   * Registriert die Werkzeuge der Gruppe. Schreibwerkzeuge nur, wenn
   * `ctx.allowWrite` gilt — und dann mit `tool(ctx, fn, { write: true })`.
   */
  register(server: McpServer, ctx: ToolContext): void;
};

export type ContentPlaceRef = { projectId: string; topicId: string | null; label: string };

/**
 * Orte für Listen: mit Topic genau dieses, sonst die Inhalte direkt am
 * Projekt (falls lesbar) und alle sichtbaren Topics.
 */
export async function listPlaces(ctx: ToolContext, projectRef: string, topicRef?: string): Promise<{ project: PlaceProject; places: ContentPlaceRef[] }> {
  const places = await ctx.places();
  const project = places.project(projectRef);
  if (topicRef) {
    const t = places.topic(project, topicRef);
    return { project, places: [{ projectId: project.id, topicId: t.id, label: `${project.name} › ${t.name}` }] };
  }
  const out: ContentPlaceRef[] = [];
  if (atLeast(project.role, "VIEWER")) out.push({ projectId: project.id, topicId: null, label: project.name });
  for (const t of project.topics) out.push({ projectId: project.id, topicId: t.id, label: `${project.name} › ${t.name}` });
  return { project, places: out };
}

/**
 * Gemeinsamer Rahmen von `list_notes`, `list_diagrams`, `list_files` und
 * `list_links`: Orte wie `listPlaces`, dann EINE Abfrage über alle Orte im
 * Dienst (`fetch`, Sortierung und Ausschnitt in der Datenbank). Liefert die
 * Seite im selben Format wie `page()` und an jeder Zeile das Etikett ihres
 * Orts; `result` ist die ganze Antwort des Dienstes (Zusatzangaben).
 */
export async function listAtPlaces<R extends PlacesPage<{ topicId: string | null }>>(
  ctx: ToolContext,
  a: { project: string; topic?: string; offset?: number; limit?: number },
  defaultLimit: number,
  fetch: (q: ListPlaces) => Promise<R>,
): Promise<{ items: Array<R["items"][number] & { place: string }>; total: number; offset: number; hasMore: boolean; labels: Map<string | null, string>; result: R }> {
  const { project, places } = await listPlaces(ctx, a.project, a.topic);
  const offset = Math.max(0, a.offset ?? 0);
  const limit = a.limit ?? defaultLimit;
  const labels = new Map(places.map((p) => [p.topicId, p.label]));
  const result = await fetch({ projectId: project.id, topicIds: places.map((p) => p.topicId), skip: offset, take: limit });
  return {
    items: result.items.map((r) => ({ ...r, place: labels.get(r.topicId) ?? "?" })),
    total: result.total,
    offset,
    hasMore: offset + limit < result.total,
    labels,
    result,
  };
}

/** Zielort für Anlegen: Projekt (direkt) oder Topic. */
export async function targetPlace(ctx: ToolContext, projectRef: string, topicRef?: string): Promise<ContentPlaceRef> {
  const places = await ctx.places();
  const project = places.project(projectRef);
  if (!topicRef) return { projectId: project.id, topicId: null, label: project.name };
  const t = places.topic(project, topicRef);
  return { projectId: project.id, topicId: t.id, label: `${project.name} › ${t.name}` };
}
