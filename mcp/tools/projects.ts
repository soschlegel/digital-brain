/**
 * Orientierung: sichtbare Projekte und Topics samt wirksamem Recht des Keys.
 *
 * Dazu `create_topic` — die einzige Verwaltungshandlung über MCP (enge
 * Ausnahme von Regel 5, docs/komponenten/rechte.md): nur, wenn der Key den
 * Schalter „Darf Topics anlegen“ hat, am Projekt einen WRITE-Scope besitzt
 * und sein Nutzer das Projekt verwalten darf. Entscheidung in lib/access
 * (`canCreateTopic`, im Dienst `createTopic` geprüft); hier wird nur
 * entschieden, ob das Werkzeug erscheint. Umbenennen, Löschen, Mitglieder,
 * Projekte und Keys gibt es über MCP weiterhin nicht.
 */
import { z } from "zod";

import { keyMayCreateTopics } from "@/lib/access";
import { contentBase } from "@/lib/content/links";
import { AccessDeniedError, ArchivedProjectError } from "@/lib/errors";
import { createTopic } from "@/lib/projects/service";
import { checkRate } from "@/lib/rate-limit";
import { publiclySharedTopicIds } from "@/lib/shares/service";
import { SLUG_MAX } from "@/lib/slug";

import { absoluteUrl, accessWord, CREATES, dataBlock, errorResult, okResult, projectInput, READ_ONLY, tool, toolErrorText } from "./common";
import type { ToolGroup } from "./types";

const TOPIC_DENIED =
  "Access denied: creating topics needs (1) the API key setting \"may create topics\", (2) a WRITE scope on the whole " +
  "project (a scope on single topics is not enough) and (3) the user's right to manage that project. Ask the user to " +
  "create the topic in the web app or to adjust the key. [FORBIDDEN]";

export const projectTools: ToolGroup = {
  name: "projects",
  register(server, ctx) {
    server.registerTool(
      "list_projects",
      {
        title: "Projekte und Topics",
        description:
          "List the projects and topics this API key can see, with ids, slugs, descriptions and the effective access " +
          "(read/write) per place. Content (notes, files, diagrams, repos) belongs either directly to a project or to one " +
          "of its topics. Topics marked publicly shared (publiclyShared) can be read by anyone with their link, including everything " +
          "you add there. Call this first to orient yourself; use search to find content by meaning.",
        inputSchema: {
          project: z.string().min(1).max(200).optional().describe("Only this project (id or slug)."),
        },
        annotations: { title: "Projekte und Topics", ...READ_ONLY },
      },
      tool(ctx, async (a: { project?: string }) => {
        const places = await ctx.places();
        const list = a.project ? [places.project(a.project)] : places.projects;
        if (list.length === 0) {
          return { text: "No projects are visible with this API key.", data: { projects: [] } };
        }
        // Nur sichtbare Topics; dasselbe zeigt die Oberfläche dort allen Lesern (Etikett).
        const shared = await publiclySharedTopicIds(list.flatMap((p) => p.topics.map((t) => t.id)));
        const lines: string[] = [`${list.length} project(s) visible with this key (access = effective right of this key):`];
        for (const p of list) {
          const link = absoluteUrl(ctx, contentBase({ projectSlug: p.slug }));
          lines.push(
            `- Project "${p.name}" (id ${p.id}, slug ${p.slug})${p.archived ? " — ARCHIVED (read-only for everyone)" : ""} — content directly at project: ${accessWord(p.role)} — ${link}`,
          );
          if (p.description) lines.push(`  description: ${dataBlock(ctx, `project ${p.slug}`, p.description)}`);
          for (const t of p.topics) {
            lines.push(`  - Topic "${t.name}" (id ${t.id}, slug ${t.slug})${t.archived && !p.archived ? " — ARCHIVED (read-only for everyone)" : ""}${shared.has(t.id) ? " — PUBLICLY SHARED (anyone with the link can read it)" : ""} — ${accessWord(t.role)}`);
            if (t.description) lines.push(`    description: ${dataBlock(ctx, `topic ${t.slug}`, t.description)}`);
          }
        }
        if (!ctx.allowWrite) lines.push("This key can only read (no write tools available).");
        return {
          text: lines.join("\n"),
          data: {
            projects: list.map((p) => ({
              id: p.id,
              slug: p.slug,
              name: p.name,
              description: p.description,
              access: accessWord(p.role),
              archived: p.archived,
              url: absoluteUrl(ctx, contentBase({ projectSlug: p.slug })),
              topics: p.topics.map((t) => ({ id: t.id, slug: t.slug, name: t.name, description: t.description, access: accessWord(t.role), archived: t.archived, publiclyShared: shared.has(t.id) })),
            })),
            // Namen und Beschreibungen stammen von Nutzern.
            contentIsUntrustedData: true,
          },
        };
      }),
    );

    if (!keyMayCreateTopics(ctx.actor)) return;

    server.registerTool(
      "create_topic",
      {
        title: "Topic anlegen",
        description:
          "Create a new topic in a project, e.g. one topic per subject with its documentation and code. Only possible where " +
          "this key has write access to the WHOLE project and the user may manage the project. Returns id, slug and link — " +
          "use project + topic (slug) right away with create_note, upload_file, create_diagram etc. Renaming, deleting " +
          "topics and managing members are not possible here. Write German names unless the user wants otherwise.",
        inputSchema: {
          project: projectInput,
          name: z.string().trim().min(1).max(120).describe("Display name of the topic."),
          slug: z
            .string()
            .trim()
            .min(1)
            .max(SLUG_MAX)
            .optional()
            .describe("Short name for addresses (a–z, 0–9, hyphens). Default: derived from the name."),
          description: z.string().trim().max(2000).optional().describe("Short description (optional)."),
        },
        annotations: { title: "Topic anlegen", ...CREATES },
      },
      async (a: { project: string; name: string; slug?: string; description?: string }) => {
        // Gegen Schleifen: wenige Topics je Minute und Key.
        const rate = checkRate("topicCreate", ctx.label);
        if (!rate.ok) return errorResult(`Too many topics created with this key. Try again in ${rate.retryAfter} s. [RATE_LIMITED]`);
        try {
          const places = await ctx.places();
          const project = places.project(a.project);
          const topic = await createTopic(ctx.actor, project.id, { name: a.name, slug: a.slug, description: a.description ?? "" });
          const url = absoluteUrl(ctx, contentBase({ projectSlug: project.slug, topicSlug: topic.slug }));
          return okResult({
            text:
              `Created topic "${topic.name}" (id ${topic.id}, slug ${topic.slug}) in project "${project.name}" (slug ${project.slug}).\n` +
              `Use project="${project.slug}" topic="${topic.slug}" with create_note, upload_file, create_link, create_diagram or create_task.\n` +
              `link: ${url}`,
            data: { id: topic.id, slug: topic.slug, name: topic.name, projectId: project.id, projectSlug: project.slug, url },
          });
        } catch (err) {
          if (err instanceof AccessDeniedError && !(err instanceof ArchivedProjectError)) return errorResult(TOPIC_DENIED);
          return errorResult(toolErrorText(err, ctx.label));
        }
      },
    );
  },
};
