/**
 * Orientierung: sichtbare Projekte und Topics samt wirksamem Recht des Keys.
 */
import { z } from "zod";

import { contentBase } from "@/lib/content/links";

import { absoluteUrl, accessWord, dataBlock, READ_ONLY, tool } from "./common";
import type { ToolGroup } from "./types";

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
          "of its topics. Call this first to orient yourself; use search to find content by meaning.",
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
        const lines: string[] = [`${list.length} project(s) visible with this key (access = effective right of this key):`];
        for (const p of list) {
          const link = absoluteUrl(ctx, contentBase({ projectSlug: p.slug }));
          lines.push(
            `- Project "${p.name}" (id ${p.id}, slug ${p.slug}) — content directly at project: ${accessWord(p.role)} — ${link}`,
          );
          if (p.description) lines.push(`  description: ${dataBlock(ctx, `project ${p.slug}`, p.description)}`);
          for (const t of p.topics) {
            lines.push(`  - Topic "${t.name}" (id ${t.id}, slug ${t.slug}) — ${accessWord(t.role)}`);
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
              access: accessWord(p.role),
              url: absoluteUrl(ctx, contentBase({ projectSlug: p.slug })),
              topics: p.topics.map((t) => ({ id: t.id, slug: t.slug, name: t.name, access: accessWord(t.role) })),
            })),
          },
        };
      }),
    );
  },
};
