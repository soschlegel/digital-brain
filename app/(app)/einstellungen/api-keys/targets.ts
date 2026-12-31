import { atLeast, listVisibleProjects, type Actor } from "@/lib/access";
import type { ApiKeyView } from "@/lib/auth/api-keys";

import { scopeName, type ScopeTarget } from "./scopes";

/** Mögliche Ziele für Scopes: Projekte und Topics, die der Nutzer selbst lesen darf (lib/access). */
export async function scopeTargets(actor: Actor): Promise<ScopeTarget[]> {
  const projects = await listVisibleProjects(actor);
  return projects.map((v) => ({
    projectId: v.project.id,
    projectName: v.project.name,
    projectReadable: atLeast(v.role, "VIEWER"),
    topics: v.topics.map((t) => ({ id: t.id, name: t.name })),
  }));
}

/** „Projekt Garten“ bzw. „Topic Garten / Beete“. */
export function scopeLabel(s: ApiKeyView["scopes"][number]): string {
  return s.project ? `Projekt ${scopeName(s)}` : `Topic ${scopeName(s)}`;
}
