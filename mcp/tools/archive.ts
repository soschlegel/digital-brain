/**
 * Notizen und Links einzeln archivieren bzw. wiederherstellen (lib/content/archive.ts,
 * Regel 7b in lib/access/rules.ts). Nur Schreib-Keys; das Recht am Ort
 * prüft der Dienst (EDITOR, nicht in archiviertem Projekt/Topic).
 *
 * Bewusst NICHT für Topics: Ein Topic archivieren ist Topic-Verwaltung
 * (`canArchiveTopic` → `canManageTopic`, nur Web-Sitzung). Verwaltung ist
 * über API-Keys nie möglich (Regel 5) — die einzige Ausnahme, Topics
 * ANLEGEN, hat einen eigenen Schalter am Key; für das Archiv gibt es keinen.
 */
import { z } from "zod";

import { setEntryArchived } from "@/lib/content/archive";
import { checkRate } from "@/lib/rate-limit";

import { errorResult, idInput, okResult, toolErrorText, UPDATES } from "./common";
import { publicTopicNote } from "./public-topic";
import type { ToolGroup } from "./types";

export const archiveTools: ToolGroup = {
  name: "archive",
  register(server, ctx) {
    if (!ctx.allowWrite) return;

    server.registerTool(
      "set_archived",
      {
        title: "Notiz oder Link archivieren",
        description:
          "Archive (archived=true) or restore (archived=false) a single note or link. Only when the user explicitly asks for it. " +
          "An archived item stays readable and searchable (listed last in search, marked archived) but is read-only for " +
          "everyone: it disappears from list_notes / list_links (unless include_archived=true), its checkboxes leave " +
          "list_tasks and reminders, and nothing can change it until it is restored. Needs write access at its place; not " +
          "possible inside an archived project or topic. Restoring in a publicly shared topic makes the item readable for anyone " +
          "with that link; the result says so (publicTopic) — tell the user. Topics and projects are archived only by their managers in the web app.",
        inputSchema: {
          type: z.enum(["note", "link"]).describe("Kind of item: note | link."),
          id: idInput("Note or link"),
          archived: z.boolean().describe("true = archive, false = restore."),
        },
        annotations: { title: "Notiz oder Link archivieren", ...UPDATES, idempotentHint: true },
      },
      async (a: { type: "note" | "link"; id: string; archived: boolean }) => {
        // Gleiche Grenze wie Verschieben: ändert, wo etwas erscheint.
        const rate = checkRate("contentMove", ctx.label);
        if (!rate.ok) return errorResult(`Too many changes with this key. Try again in ${rate.retryAfter} s. [RATE_LIMITED]`);
        try {
          const r = await setEntryArchived(ctx.actor, a.type, a.id, a.archived);
          const what = a.type === "note" ? "Note" : "Link";
          const state = a.archived ? "archived (read-only)" : "restored (editable again)";
          // Nur beim Wiederherstellen: Archiviertes zeigt der Link des Topics nicht.
          const pub = await publicTopicNote(a.archived ? null : r.topicId);
          return okResult({
            text: r.changed ? `${what} ${a.id} is now ${state}.${pub.line}` : `${what} ${a.id} was already ${a.archived ? "archived" : "not archived"} — nothing changed.${pub.line}`,
            data: { type: a.type, id: a.id, archived: a.archived, changed: r.changed, ...pub.data },
          });
        } catch (err) {
          return errorResult(toolErrorText(err, ctx.label));
        }
      },
    );
  },
};
