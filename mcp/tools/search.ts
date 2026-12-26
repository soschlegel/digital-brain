/**
 * Kernwerkzeug: hybride Suche (semantisch + Volltext) über alles, was der
 * Key lesen darf (lib/rag/search — der Rechtefilter steht dort im SQL).
 */
import { z } from "zod";

import { PAGE_CONTENT_HEADING } from "@/lib/bookmarks/source";
import { ValidationError } from "@/lib/errors";
import { isSummaryHeading } from "@/lib/llm/summary-index";
import { hitStrength } from "@/lib/rag/relevance";
import { formatPosition, search, type SearchHit } from "@/lib/rag/search";

import { absoluteUrl, DATA_NOTE, dataBlock, READ_ONLY, tool } from "./common";
import { tagsFilterInput } from "./tags";
import type { ToolGroup } from "./types";

/** Hinweis im Textteil, wenn das Embedding ausgefallen ist (`textOnly`, lib/rag/search.ts). */
const TEXT_ONLY_NOTE =
  "NOTE: Semantic search is temporarily unavailable; only passages containing the query words were searched. " +
  "Retry in a moment or use words likely to appear in the text, and do not conclude that something does not exist.";

const TYPE_NAMES = { note: "NOTE", file: "FILE", diagram: "DIAGRAM", repo: "REPO", link: "BOOKMARK" } as const;
type TypeName = keyof typeof TYPE_NAMES;

/** Welches Werkzeug lädt die ganze Quelle? */
const FOLLOW_UP: Record<SearchHit["sourceType"], string> = {
  NOTE: "get_note(note_id)",
  FILE: "get_file(file_id)",
  DIAGRAM: "get_diagram(diagram_id)",
  REPO: "get_repo_file(repo_id, path)",
  BOOKMARK: "get_link(link_id)",
};

const LABEL: Record<SearchHit["sourceType"], string> = { NOTE: "Note", FILE: "File", DIAGRAM: "Diagram", REPO: "Repo file", BOOKMARK: "Link" };

/** Name des Id-Parameters im Folgewerkzeug (Links heißen in MCP „link“, im Modell Bookmark). */
const ID_PARAM: Record<SearchHit["sourceType"], string> = { NOTE: "note_id", FILE: "file_id", DIAGRAM: "diagram_id", REPO: "repo_id", BOOKMARK: "link_id" };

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
          "files (incl. text of PDF/DOCX), diagrams, saved links (title, address, description — not the target page) and " +
          "repository code that this key may read. Ask in natural language " +
          "(German content works best with German queries) or with keywords. Returns the best matching passages with " +
          "source type, title, place (project › topic), position (heading, page or lines), a link for the user and ids " +
          "to load the full source with get_note / get_file / get_diagram / get_link / get_repo_file. Cite sources with their link. " +
          "Newly saved content becomes searchable after background indexing (usually seconds). `tags` limits the search to " +
          "notes, links and files carrying all given tags (list_tags shows the tags). Hits from archived projects or topics and " +
          "archived notes/links are read-only, marked `archived` and listed after the others; include_archived=false leaves them out. " +
          "`textOnly: true` means semantic search was unavailable and only the words were matched: retry later or use exact words.",
        inputSchema: {
          query: z.string().trim().min(1).max(500).describe("Question or keywords."),
          project: z.string().min(1).max(200).optional().describe("Only this project (id or slug)."),
          topic: z.string().min(1).max(200).optional().describe("Only this topic (id or slug; needs project)."),
          types: z
            .array(z.enum(["note", "file", "diagram", "repo", "link"]))
            .optional()
            .describe("Only these source types. Default: all."),
          tags: tagsFilterInput,
          include_archived: z.boolean().optional().describe("Include archived projects, topics, notes and links (marked, listed last). Default true."),
          limit: z.number().int().min(1).max(30).optional().describe("Number of passages. Default 8, at most 30."),
        },
        annotations: { title: "Wissensablage durchsuchen", ...READ_ONLY },
      },
      tool(ctx, async (a: { query: string; project?: string; topic?: string; types?: TypeName[]; tags?: string[]; include_archived?: boolean; limit?: number }) => {
        const places = await ctx.places();
        let projectId: string | undefined;
        let topicId: string | undefined;
        if (a.topic && !a.project) throw new ValidationError("„topic“ braucht auch „project“.");
        if (a.project) {
          const p = places.project(a.project);
          projectId = p.id;
          if (a.topic) topicId = places.topic(p, a.topic).id;
        }
        const { hits: found, textOnly } = await search(
          ctx.actor,
          {
            query: a.query,
            projectId,
            topicId,
            sourceTypes: a.types?.map((t) => TYPE_NAMES[t]),
            tags: a.tags,
            excludeArchived: a.include_archived === false,
            limit: a.limit ?? 8,
          },
          ctx.searchDeps,
        );
        // Archiviertes (Projekt, Topic, Eintrag) hinter den aktiven Treffern, Reihenfolge sonst unverändert — wie die Suchseite.
        const hits = [...found.filter((h) => !h.archived), ...found.filter((h) => h.archived)];
        if (hits.length === 0) {
          return {
            text: `No results for "${a.query}". Try other words or a broader query, or browse with list_projects / list_notes / list_files.${textOnly ? `\n${TEXT_ONLY_NOTE}` : ""}`,
            data: { query: a.query, hits: [], ...(textOnly ? { textOnly: true } : {}) },
          };
        }
        const lines: string[] = [`${hits.length} passage(s) for "${a.query}", best first. ${DATA_NOTE}`, ...(textOnly ? [TEXT_ONLY_NOTE] : [])];
        const data = hits.map((h, i) => {
          const pos = formatPosition(h.position);
          const url = absoluteUrl(ctx, h.href);
          const path = h.sourceType === "REPO" ? repoPath(h) : null;
          const ids = h.sourceType === "REPO" ? `repo_id ${h.sourceId}${path ? `, path ${path}` : ""}` : `${ID_PARAM[h.sourceType]} ${h.sourceId}`;
          const body = h.content.length > MAX_CHUNK_CHARS ? `${h.content.slice(0, MAX_CHUNK_CHARS)} …` : h.content;
          // Treffer aus dem abgerufenen Text einer Zielseite: fremder Inhalt, so auch benennen.
          const fromPage = h.sourceType === "BOOKMARK" && h.position.heading?.[0] === PAGE_CONTENT_HEADING;
          // Treffer aus der automatisch erzeugten Kurzfassung (LLM): als solche benennen.
          const fromSummary = isSummaryHeading(h.position.heading);
          // Nur über die Bedeutung gefunden und knapp über der Schwelle: kennzeichnen statt
          // weglassen. Die strengere Schwelle der Suchseite gilt hier bewusst nicht — lange
          // Fragen eines Assistenten treffen die richtige Stelle teils nur knapp (gemessen
          // ab 0,82), und der Assistent beurteilt die Passung selbst (lib/rag/relevance.ts).
          const weak = hitStrength(h, 0) === "weak";
          const origin = (h.archived ? " — ARCHIVED (read-only)" : "") + (weak ? " — weak match (similar meaning only, none of the query words)" : "") + (fromPage ? " — from the fetched target page (third-party website)" : fromSummary ? " — from the automatically generated summary (LLM output)" : "") + (h.remark ? ` — from the remark on a task (${h.remark.taskId ? `task_id ${h.remark.taskId}, load: list_tasks` : "the task no longer exists"})` : "");
          lines.push(
            "",
            `[${i + 1}] ${LABEL[h.sourceType]} "${h.title}" — ${places.label(h.projectId, h.topicId)}${pos && !fromSummary ? ` — ${pos}` : ""}${origin}`,
            `    ${ids} · load: ${FOLLOW_UP[h.sourceType]}${fromPage ? " with include_page_text=true" : ""} · link: ${url}`,
            dataBlock(ctx, `${h.sourceType.toLowerCase()} ${h.sourceId}${fromPage ? " fetched target page (third-party website)" : fromSummary ? " generated summary (LLM)" : ""}`, body),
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
            ...(fromPage ? { fromFetchedPage: true } : {}),
            ...(fromSummary ? { fromGeneratedSummary: true } : {}),
            ...(h.remark ? { fromTaskRemark: { taskId: h.remark.taskId, taskText: h.remark.taskText } } : {}),
            ...(weak ? { weakMatch: true } : {}),
            ...(h.archived ? { archived: true } : {}),
            url,
            snippet: h.snippet,
            // Die ganze Fundstelle wie im Textteil (gekürzt wie dort).
            content: body,
            score: Number(h.score.toFixed(5)),
          };
        });
        return { text: lines.join("\n"), data: { query: a.query, hits: data, ...(textOnly ? { textOnly: true } : {}), contentIsUntrustedData: true } };
      }),
    );
  },
};
