/**
 * Kernwerkzeug: hybride Suche (semantisch + Volltext) über alles, was der
 * Key lesen darf (lib/rag/search — der Rechtefilter steht dort im SQL).
 */
import { z } from "zod";

import { ValidationError } from "@/lib/errors";
import { formatPosition, search, type SearchHit } from "@/lib/rag/search";

import { absoluteUrl, DATA_NOTE, dataBlock, READ_ONLY, tool } from "./common";
import type { ToolGroup } from "./types";

const TYPE_NAMES = { note: "NOTE", file: "FILE", diagram: "DIAGRAM", repo: "REPO" } as const;
type TypeName = keyof typeof TYPE_NAMES;

/** Welches Werkzeug lädt die ganze Quelle? */
const FOLLOW_UP: Record<SearchHit["sourceType"], string> = {
  NOTE: "get_note(note_id)",
  FILE: "get_file(file_id)",
  DIAGRAM: "get_diagram(diagram_id)",
  REPO: "get_repo_file(repo_id, path)",
};

const LABEL: Record<SearchHit["sourceType"], string> = { NOTE: "Note", FILE: "File", DIAGRAM: "Diagram", REPO: "Repo file" };

/** Ein Chunk ist höchstens ~1600 Zeichen; zur Sicherheit begrenzt. */
const MAX_CHUNK_CHARS = 2000;

function repoPath(hit: SearchHit): string | null {
  // Der Dateipfad steht verlässlich im Link (lib/git/links.ts, repoFileHrefFrom): …/repos/<slug>/datei/<pfad>.
  try {
    const u = new URL(hit.href, "http://x");
    const m = /\/repos\/[^/]+\/datei\/(.+)$/.exec(u.pathname);
    return m ? m[1].split("/").map(decodeURIComponent).join("/") : null;
  } catch {
    return null;
  }
}

export const searchTools: ToolGroup = {
  name: "search",
  register(server, ctx) {
    server.registerTool(
      "search",
      {
        title: "Wissensablage durchsuchen",
        description:
          "START HERE for any question about the user's knowledge base. Hybrid semantic + full-text search over notes, " +
          "files (incl. text of PDF/DOCX), diagrams and repository code that this key may read. Ask in natural language " +
          "(German content works best with German queries) or with keywords. Returns the best matching passages with " +
          "source type, title, place (project › topic), position (heading, page or lines), a link for the user and ids " +
          "to load the full source with get_note / get_file / get_diagram / get_repo_file. Cite sources with their link. " +
          "Newly saved content becomes searchable after background indexing (usually seconds).",
        inputSchema: {
          query: z.string().trim().min(1).max(500).describe("Question or keywords."),
          project: z.string().min(1).max(200).optional().describe("Only this project (id or slug)."),
          topic: z.string().min(1).max(200).optional().describe("Only this topic (id or slug; needs project)."),
          types: z
            .array(z.enum(["note", "file", "diagram", "repo"]))
            .optional()
            .describe("Only these source types. Default: all."),
          limit: z.number().int().min(1).max(30).optional().describe("Number of passages. Default 8, at most 30."),
        },
        annotations: { title: "Wissensablage durchsuchen", ...READ_ONLY },
      },
      tool(ctx, async (a: { query: string; project?: string; topic?: string; types?: TypeName[]; limit?: number }) => {
        const places = await ctx.places();
        let projectId: string | undefined;
        let topicId: string | undefined;
        if (a.topic && !a.project) throw new ValidationError("„topic“ braucht auch „project“.");
        if (a.project) {
          const p = places.project(a.project);
          projectId = p.id;
          if (a.topic) topicId = places.topic(p, a.topic).id;
        }
        const hits = await search(
          ctx.actor,
          {
            query: a.query,
            projectId,
            topicId,
            sourceTypes: a.types?.map((t) => TYPE_NAMES[t]),
            limit: a.limit ?? 8,
          },
          ctx.searchDeps,
        );
        if (hits.length === 0) {
          return {
            text: `No results for "${a.query}". Try other words or a broader query, or browse with list_projects / list_notes / list_files.`,
            data: { query: a.query, hits: [] },
          };
        }
        const lines: string[] = [`${hits.length} passage(s) for "${a.query}", best first. ${DATA_NOTE}`];
        const data = hits.map((h, i) => {
          const pos = formatPosition(h.position);
          const url = absoluteUrl(ctx, h.href);
          const path = h.sourceType === "REPO" ? repoPath(h) : null;
          const ids = h.sourceType === "REPO" ? `repo_id ${h.sourceId}${path ? `, path ${path}` : ""}` : `${h.sourceType.toLowerCase()}_id ${h.sourceId}`;
          const body = h.content.length > MAX_CHUNK_CHARS ? `${h.content.slice(0, MAX_CHUNK_CHARS)} …` : h.content;
          lines.push(
            "",
            `[${i + 1}] ${LABEL[h.sourceType]} "${h.title}" — ${places.label(h.projectId, h.topicId)}${pos ? ` — ${pos}` : ""}`,
            `    ${ids} · load: ${FOLLOW_UP[h.sourceType]} · link: ${url}`,
            dataBlock(ctx, `${h.sourceType.toLowerCase()} ${h.sourceId}`, body),
          );
          return {
            rank: i + 1,
            sourceType: h.sourceType,
            sourceId: h.sourceId,
            ...(path ? { path } : {}),
            title: h.title,
            projectId: h.projectId,
            topicId: h.topicId,
            place: places.label(h.projectId, h.topicId),
            position: h.position,
            url,
            snippet: h.snippet,
            score: Number(h.score.toFixed(5)),
          };
        });
        return { text: lines.join("\n"), data: { query: a.query, hits: data } };
      }),
    );
  },
};
