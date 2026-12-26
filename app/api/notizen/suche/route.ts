/**
 * Notizen nach Titel suchen — für „Notiz verlinken“ im Editor.
 * GET /api/notizen/suche?q=…&projectId=… → { notes: [{ id, title, href, place }] }
 * Nur lesbare Notizen (lib/content/notes.ts → lib/access); Treffer im
 * Projekt der bearbeiteten Notiz zuerst. Reine Titelsuche in der Datenbank
 * (ILIKE, höchstens 20 Treffer) — günstig, daher ohne eigene Ratenbegrenzung.
 */
import { requireActor } from "@/lib/auth/session";
import { noteHref } from "@/lib/content/links";
import { searchNoteTitles } from "@/lib/content/notes";
import { apiError } from "@/lib/http/response";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const actor = await requireActor();
    const url = new URL(req.url);
    const notes = await searchNoteTitles(actor, { query: url.searchParams.get("q") ?? "", projectId: url.searchParams.get("projectId") || null });
    return Response.json(
      {
        notes: notes.map((n) => ({
          id: n.id,
          title: n.title,
          href: noteHref({ projectSlug: n.projectSlug, topicSlug: n.topicSlug }, n.id),
          place: n.topicName ? `${n.projectName} · ${n.topicName}` : n.projectName,
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return apiError(err);
  }
}
