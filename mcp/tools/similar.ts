/**
 * „Ähnliches“ über MCP: `similar_items` (lesen). Dienst lib/rag/similar.ts —
 * gespeicherte Vektoren, kein Modellaufruf; die Quelle prüft
 * requireContentRole (VIEWER, Key-Scopes inklusive), die Nachbarn
 * readableScope im SQL. Titel sind Nutzerdaten (Daten-Markierung).
 */
import { z } from "zod";

import { findSimilar, type SimilarSourceType } from "@/lib/rag/similar";
import { SIMILAR_MAX_LIMIT } from "@/lib/rag/similar-pick";

import { absoluteUrl, DATA_NOTE, dataBlock, idInput, READ_ONLY, tool } from "./common";
import type { ToolGroup } from "./types";

const TYPES = { note: "NOTE", file: "FILE", link: "BOOKMARK", diagram: "DIAGRAM" } as const satisfies Record<string, SimilarSourceType>;
type TypeName = keyof typeof TYPES;
const NAME_OF: Record<SimilarSourceType, TypeName> = { NOTE: "note", FILE: "file", BOOKMARK: "link", DIAGRAM: "diagram" };

export const similarTools: ToolGroup = {
  name: "similar",
  register(server, ctx) {
    server.registerTool(
      "similar_items",
      {
        title: "Ähnliche Einträge",
        description:
          "Find items that are very similar in meaning to one note, file, link or diagram — e.g. to spot duplicates before " +
          "creating something or to connect related items. Uses the stored search index (no new query text needed); only " +
          "items this key may read. The threshold is strict: mostly near-duplicates and very close items are returned, an " +
          "empty list is normal. Items already linked with the source (references either way) are left out. Returns title, " +
          "place, similarity (cosine, 0–1) and ids to load them with get_note / get_file / get_link / get_diagram. " +
          "`state: pending` means the item is not indexed yet — ask again in a few seconds.",
        inputSchema: {
          type: z.enum(["note", "file", "link", "diagram"]).describe("Kind of the source item."),
          id: idInput("Source item"),
          limit: z.number().int().min(1).max(SIMILAR_MAX_LIMIT).optional().describe(`Number of items. Default 3, at most ${SIMILAR_MAX_LIMIT}.`),
        },
        annotations: { title: "Ähnliche Einträge", ...READ_ONLY },
      },
      tool(ctx, async (a: { type: TypeName; id: string; limit?: number }) => {
        const res = await findSimilar(ctx.actor, { type: TYPES[a.type], id: a.id, limit: a.limit ?? 3 });
        if (res.state === "pending") {
          return { text: `The ${a.type} is not indexed yet — ask again in a few seconds.`, data: { state: res.state, items: [] } };
        }
        if (res.state === "unavailable") {
          return { text: `The ${a.type} cannot be compared (not indexable or indexing failed).`, data: { state: res.state, items: [] } };
        }
        if (res.items.length === 0) return { text: `No very similar items for this ${a.type}.`, data: { state: res.state, items: [] } };
        const lines: string[] = [];
        const data = res.items.map((i) => {
          const type = NAME_OF[i.sourceType];
          const url = absoluteUrl(ctx, i.href);
          lines.push(
            `- ${type} ${JSON.stringify(i.title)} (${type}_id ${i.sourceId}) — ${i.place}${i.archived ? " (archived)" : i.hidden ? " (hidden by the user)" : ""} — similarity ${i.similarity.toFixed(3)} — load: get_${type} — ${url}`,
          );
          return { type, id: i.sourceId, title: i.title, projectId: i.projectId, topicId: i.topicId, place: i.place, archived: i.archived, similarity: i.similarity, url };
        });
        return {
          text: `${res.items.length} similar item(s), most similar first. ${DATA_NOTE}\n${dataBlock(ctx, "similar items", lines.join("\n"))}`,
          data: { state: res.state, items: data, contentIsUntrustedData: true },
        };
      }),
    );
  },
};
