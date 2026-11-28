/**
 * Schnittstelle einer Werkzeuggruppe. Neue Gruppe = neue Datei unter
 * mcp/tools/, die ein `ToolGroup` exportiert, plus eine Zeile in
 * `TOOL_GROUPS` (mcp/tools/index.ts).
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { atLeast } from "@/lib/access";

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

/** Zielort für Anlegen: Projekt (direkt) oder Topic. */
export async function targetPlace(ctx: ToolContext, projectRef: string, topicRef?: string): Promise<ContentPlaceRef> {
  const places = await ctx.places();
  const project = places.project(projectRef);
  if (!topicRef) return { projectId: project.id, topicId: null, label: project.name };
  const t = places.topic(project, topicRef);
  return { projectId: project.id, topicId: t.id, label: `${project.name} › ${t.name}` };
}
