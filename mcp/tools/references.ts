/**
 * Verweise für die Lese-Werkzeuge (keine eigene Werkzeuggruppe):
 * - get_note nennt die internen Verweise der Notiz strukturiert (Titel nur
 *   für Ziele, die der Key lesen darf — lib/content/references.ts),
 * - get_file / get_link / get_diagram nennen „verwendet in“ (nur Notizen,
 *   die der Key lesen darf).
 * Rechte ausschließlich über lib/access (readableWhere in den Diensten).
 */
import type { ContentReference } from "@/lib/content/reference-parse";
import { listReferencingNotes, referencesOf, resolveReferences } from "@/lib/content/references";

import type { ToolContext } from "../context";
import { absoluteUrl } from "./common";

export type UsedInEntry = { id: string; title: string; place: string; url: string };

/** „Verwendet in“ als Kopfzeile und Daten (höchstens 50 Notizen). */
export async function usedIn(ctx: ToolContext, target: ContentReference): Promise<{ line: string; data: UsedInEntry[] }> {
  const notes = await listReferencingNotes(ctx.actor, target, { limit: 50 });
  const data = notes.map((n) => ({ id: n.id, title: n.title, place: n.place, url: absoluteUrl(ctx, n.href) }));
  const line = data.length
    ? `used in ${data.length} note(s): ${data.map((n) => `"${n.title}" (note ${n.id})`).join("; ")}`
    : "used in: no readable note links here";
  return { line, data };
}

export type NoteReferenceEntry = { type: string; id: string; accessible: boolean; title?: string; url?: string };

/** Verweise im Markdown einer Notiz, aufgelöst nach dem Leserecht des Keys. */
export async function noteReferences(ctx: ToolContext, noteId: string, content: string): Promise<{ line: string | null; data: NoteReferenceEntry[] }> {
  const resolved = await resolveReferences(ctx.actor, referencesOf(noteId, content));
  const data = resolved.map((r) =>
    r.accessible ? { type: r.type, id: r.id, accessible: true, title: r.title, url: r.href ? absoluteUrl(ctx, r.href) : undefined } : { type: r.type, id: r.id, accessible: false },
  );
  if (data.length === 0) return { line: null, data };
  const words = { NOTE: "note", FILE: "file", BOOKMARK: "link", DIAGRAM: "diagram" } as Record<string, string>;
  const line = `references: ${data
    .map((r) => (r.accessible ? `${words[r.type]} "${r.title}" (id ${r.id})` : `${words[r.type]} ${r.id} (not accessible or deleted)`))
    .join("; ")}`;
  return { line, data };
}
