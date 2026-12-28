/**
 * Grafiken: Mermaid (Text — der bevorzugte Weg für KI) und Excalidraw
 * (JSON-Szene). Auflisten, lesen, anlegen, ändern, Versionen. Rechte,
 * Prüfung, Versionierung und Audit liegen in lib/diagrams/service.ts.
 */
import { z } from "zod";

import { contentBase } from "@/lib/content/links";
import { EXCALIDRAW_MAX_BYTES, MERMAID_MAX_CHARS, TITLE_MAX } from "@/lib/diagrams/content";
import { excalidrawTexts } from "@/lib/diagrams/index-text";
import {
  createDiagram,
  getDiagram,
  getDiagramVersion,
  listDiagramsAtPlaces,
  listDiagramVersions,
  renameDiagram,
  updateDiagramContent,
} from "@/lib/diagrams/service";
import { MERMAID_TEMPLATES } from "@/lib/diagrams/templates";
import { ConflictError, ValidationError } from "@/lib/errors";

import type { ToolContext } from "../context";
import {
  absoluteUrl,
  accessWord,
  baseVersionInput,
  continuation,
  CREATES,
  DATA_NOTE,
  dataBlock,
  idInput,
  limitInput,
  offsetInput,
  page,
  pageFooter,
  projectInput,
  READ_ONLY,
  textWindow,
  tool,
  topicInput,
  untrustedContent,
  UPDATES,
  when,
  who,
} from "./common";
import { inboxFilterInput, inboxStates, inboxWord } from "./inbox";
import { usedIn } from "./references";
import { publicTopicNote } from "./public-topic";
import { listAtPlaces, targetPlace, type ToolGroup } from "./types";

const DEFAULT_JSON_CHARS = 20_000;
const MAX_JSON_CHARS = 100_000;

async function diagramUrl(ctx: ToolContext, d: { id: string; projectId: string; topicId: string | null }): Promise<string> {
  const slugs = (await ctx.places()).slugs(d.projectId, d.topicId);
  return slugs ? absoluteUrl(ctx, `${contentBase(slugs)}/grafiken/${d.id}`) : "";
}

const KIND_WORD = { MERMAID: "Mermaid", EXCALIDRAW: "Excalidraw" } as const;

export const diagramTools: ToolGroup = {
  name: "diagrams",
  register(server, ctx) {
    server.registerTool(
      "list_diagrams",
      {
        title: "Grafiken auflisten",
        description:
          "List diagrams (Mermaid and Excalidraw) of a project (directly at the project and in all visible topics) or of " +
          "one topic, newest change first, with ids, kinds, versions and links. Diagrams lying in an inbox carry `inbox` (new|reviewed); `inbox` filters by it. " +
          "Use get_diagram for the source.",
        inputSchema: { project: projectInput, topic: topicInput.optional(), inbox: inboxFilterInput, limit: limitInput(50, 200), offset: offsetInput },
        annotations: { title: "Grafiken auflisten", ...READ_ONLY },
      },
      tool(ctx, async (a: { project: string; topic?: string; inbox?: "new" | "reviewed"; limit?: number; offset?: number }) => {
        const p = await listAtPlaces(ctx, a, 50, (q) => listDiagramsAtPlaces(ctx.actor, q, { inbox: a.inbox }));
        if (p.total === 0) return { text: a.inbox ? "No matching diagrams here." : "No diagrams here.", data: { total: 0, diagrams: [] } };
        const rows = await Promise.all(p.items.map(async (d) => ({ ...d, url: await diagramUrl(ctx, d) })));
        const inbox = await inboxStates("diagram", rows.map((d) => d.id));
        const lines = [`${p.total} diagram(s):`];
        for (const d of rows) lines.push(`- "${d.title}" (id ${d.id}, ${KIND_WORD[d.kind]}, v${d.version}, ${when(d.updatedAt)}${inboxWord(inbox.get(d.id))}) — ${d.place} — ${d.url}`);
        return {
          text: lines.join("\n") + pageFooter(p),
          data: {
            total: p.total,
            offset: p.offset,
            hasMore: p.hasMore,
            diagrams: rows.map((d) => ({ id: d.id, title: d.title, kind: d.kind, version: d.version, updatedAt: d.updatedAt.toISOString(), place: d.place, projectId: d.projectId, topicId: d.topicId, ...(inbox.has(d.id) ? { inbox: inbox.get(d.id) } : {}), url: d.url })),
          },
        };
      }),
    );

    server.registerTool(
      "get_diagram",
      {
        title: "Grafik lesen",
        description:
          "Read a diagram. Mermaid: the full source. Excalidraw: the texts in the drawing and — with include_json — the " +
          "scene JSON (paged by characters). `version` shows an older version. Pass the current version as base_version " +
          "to update_diagram.",
        inputSchema: {
          diagram_id: idInput("Diagram"),
          version: z.number().int().positive().optional().describe("Older version. Default: current."),
          include_json: z.boolean().optional().describe("Excalidraw only: include the scene JSON. Default false."),
          offset: z.number().int().min(0).optional().describe("Excalidraw JSON: start character. Default 0."),
          max_chars: z.number().int().min(100).max(MAX_JSON_CHARS).optional().describe(`Excalidraw JSON: characters to return. Default ${DEFAULT_JSON_CHARS}.`),
        },
        annotations: { title: "Grafik lesen", ...READ_ONLY },
      },
      tool(ctx, async (a: { diagram_id: string; version?: number; include_json?: boolean; offset?: number; max_chars?: number }) => {
        const d = await getDiagram(ctx.actor, a.diagram_id);
        const places = await ctx.places();
        const url = await diagramUrl(ctx, d);
        let content = d.content;
        let shown = d.version;
        if (a.version !== undefined && a.version !== d.version) {
          const v = await getDiagramVersion(ctx.actor, d.id, a.version);
          content = v.content;
          shown = v.version;
        }
        const used = await usedIn(ctx, { type: "DIAGRAM", id: d.id });
        const head = [
          `${KIND_WORD[d.kind]} diagram "${d.title}" (id ${d.id})`,
          `place: ${places.label(d.projectId, d.topicId)} · access: ${accessWord(d.role)}`,
          shown === d.version
            ? `version: ${d.version} (current — use as base_version) · updated ${when(d.updatedAt)} · created by ${who(d.createdBy)}`
            : `version: ${shown} (OLD — current is ${d.version})`,
          `link: ${url}`,
          used.line,
          DATA_NOTE,
        ];
        const data: Record<string, unknown> = {
          id: d.id,
          title: d.title,
          kind: d.kind,
          version: shown,
          currentVersion: d.version,
          projectId: d.projectId,
          topicId: d.topicId,
          place: places.label(d.projectId, d.topicId),
          access: accessWord(d.role),
          url,
          usedIn: used.data,
        };
        if (d.kind === "MERMAID") {
          Object.assign(data, untrustedContent(content));
          return { text: `${head.join("\n")}\n${dataBlock(ctx, `diagram ${d.id}`, `\`\`\`mermaid\n${content}\n\`\`\``)}`, data };
        }
        const texts = excalidrawTexts(content);
        let elements = 0;
        try {
          const parsed = JSON.parse(content) as { elements?: Array<{ isDeleted?: boolean }> };
          elements = (parsed.elements ?? []).filter((e) => !e.isDeleted).length;
        } catch {
          // ungültige Szene: nur die Texte (leer)
        }
        let body = `${elements} element(s). Texts in the drawing:\n${texts.length ? texts.map((t) => `- ${t}`).join("\n") : "(none)"}`;
        let more = "";
        // Strukturiert: Elementzahl, Texte und (mit include_json) der JSON-Ausschnitt — alles als Daten gekennzeichnet.
        Object.assign(data, { elements, texts, contentIsUntrustedData: true });
        if (a.include_json) {
          const w = textWindow(content, a.offset ?? 0, a.max_chars ?? DEFAULT_JSON_CHARS);
          body += `\n\nScene JSON:\n${w.part}`;
          more = continuation(w);
          Object.assign(data, { jsonChars: w.total, offset: w.start, hasMore: w.more, nextOffset: w.more ? w.end : null, content: w.part });
        }
        return { text: `${head.join("\n")}\n${dataBlock(ctx, `diagram ${d.id}`, body)}${more}`, data };
      }),
    );

    server.registerTool(
      "list_diagram_versions",
      {
        title: "Versionen einer Grafik",
        description: "List the saved versions of a diagram (newest first). Read one with get_diagram(version).",
        inputSchema: { diagram_id: idInput("Diagram"), limit: limitInput(50, 500), offset: offsetInput },
        annotations: { title: "Versionen einer Grafik", ...READ_ONLY },
      },
      tool(ctx, async (a: { diagram_id: string; limit?: number; offset?: number }) => {
        const versions = await listDiagramVersions(ctx.actor, a.diagram_id);
        const p = page(versions, a.offset ?? 0, a.limit ?? 50);
        const lines = [`${p.total} version(s) of diagram ${a.diagram_id}:`];
        for (const v of p.items) lines.push(`- v${v.version}: "${v.title}" — ${when(v.createdAt)} by ${who(v.author)}`);
        return {
          text: lines.join("\n") + pageFooter(p),
          data: { total: p.total, versions: p.items.map((v) => ({ version: v.version, title: v.title, createdAt: v.createdAt.toISOString(), author: who(v.author) })) },
        };
      }),
    );

    if (!ctx.allowWrite) return;

    server.registerTool(
      "create_diagram",
      {
        title: "Grafik anlegen",
        description:
          "Create a diagram at a project or in a topic (needs write access there). PREFER MERMAID for diagrams you " +
          "generate (flowchart, sequenceDiagram, erDiagram, mindmap, gantt, stateDiagram-v2, classDiagram …): pass the " +
          "Mermaid source as `content` without ``` fences. Excalidraw (free drawing) takes a scene JSON " +
          '({"type":"excalidraw","elements":[…]}) and is meant for drawing by hand in the app; without content an empty ' +
          `scene is created. Mermaid without content starts from a template (${MERMAID_TEMPLATES.map((t) => t.id).join(", ")}). ` +
          "Mermaid syntax is checked only in the browser — write valid syntax; the user sees errors in the editor.",
        inputSchema: {
          project: projectInput,
          topic: topicInput.optional().describe("Topic id or slug. Omit to attach the diagram directly to the project."),
          title: z.string().trim().min(1).max(TITLE_MAX),
          kind: z.enum(["MERMAID", "EXCALIDRAW"]).optional().describe("Default MERMAID."),
          content: z.string().max(EXCALIDRAW_MAX_BYTES).optional().describe(`Mermaid source (up to ${MERMAID_MAX_CHARS} characters) or Excalidraw scene JSON.`),
          template: z.string().max(50).optional().describe("Mermaid only, without content: template id."),
        },
        annotations: { title: "Grafik anlegen", ...CREATES },
      },
      tool(
        ctx,
        async (a: { project: string; topic?: string; title: string; kind?: "MERMAID" | "EXCALIDRAW"; content?: string; template?: string }) => {
          const target = await targetPlace(ctx, a.project, a.topic);
          const kind = a.kind ?? "MERMAID";
          const content = kind === "MERMAID" && a.content !== undefined ? stripFence(a.content) : a.content;
          const d = await createDiagram(ctx.actor, { projectId: target.projectId, topicId: target.topicId, title: a.title, kind, content, template: a.template });
          const url = await diagramUrl(ctx, d);
          const pub = await publicTopicNote(d.topicId);
          return {
            text: `Created ${KIND_WORD[d.kind]} diagram "${d.title}" (id ${d.id}, version ${d.version}) in ${target.label}.${pub.line}\nlink: ${url}`,
            data: { id: d.id, title: d.title, kind: d.kind, version: d.version, ...pub.data, url },
          };
        },
        { write: true },
      ),
    );

    server.registerTool(
      "update_diagram",
      {
        title: "Grafik ändern",
        description:
          "Change a diagram: new `content` (full Mermaid source, or full Excalidraw scene JSON) and/or a new `title`. Read " +
          "it first (get_diagram) and pass its current version as base_version — a concurrent change in the browser then " +
          "causes a conflict instead of being overwritten. Each content change creates a new version; older ones stay available.",
        inputSchema: {
          diagram_id: idInput("Diagram"),
          base_version: baseVersionInput,
          content: z.string().max(EXCALIDRAW_MAX_BYTES).optional().describe("New full content (Mermaid without ``` fences)."),
          title: z.string().trim().min(1).max(TITLE_MAX).optional(),
        },
        annotations: { title: "Grafik ändern", ...UPDATES },
      },
      tool(
        ctx,
        async (a: { diagram_id: string; base_version: number; content?: string; title?: string }) => {
          if (a.content === undefined && a.title === undefined) throw new ValidationError("Nichts zu ändern: content oder title angeben.");
          const current = await getDiagram(ctx.actor, a.diagram_id);
          if (current.version !== a.base_version) {
            throw new ConflictError(`Die Grafik ist inzwischen bei Version ${current.version}.`);
          }
          let version = current.version;
          let changed = false;
          if (a.content !== undefined) {
            const content = current.kind === "MERMAID" ? stripFence(a.content) : a.content;
            const res = await updateDiagramContent(ctx.actor, current.id, { content, baseVersion: a.base_version });
            version = res.version;
            changed = res.changed;
          }
          if (a.title !== undefined && a.title !== current.title) {
            await renameDiagram(ctx.actor, current.id, a.title);
            changed = true;
          }
          const url = await diagramUrl(ctx, current);
          const title = a.title ?? current.title;
          const pub = await publicTopicNote(current.topicId);
          return {
            text: changed ? `Updated diagram "${title}" (id ${current.id}) — version ${version}.${pub.line}\nlink: ${url}` : `No change: diagram "${title}" already had this content (version ${version}).${pub.line}`,
            data: { id: current.id, title, version, changed, ...pub.data, url },
          };
        },
        { write: true },
      ),
    );
  },
};

/** Modelle schicken Mermaid gern in ```mermaid … ``` — den Zaun entfernen. */
export function stripFence(src: string): string {
  const m = /^\s*```(?:mermaid)?[ \t]*\r?\n([\s\S]*?)\r?\n```\s*$/.exec(src);
  return m ? m[1] : src;
}
