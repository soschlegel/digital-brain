/**
 * ABAP-Ansicht von abapGit-Repos für Assistenten (nur lesend): Paketbaum,
 * Objektliste, ein Objekt mit allen Teilen. Dieselben Dienste wie die
 * Oberfläche (lib/git/abap/service.ts) — Rechte über lib/git bzw.
 * lib/access (VIEWER am Ort des Repos, Scopes des Keys).
 */
import { z } from "zod";

import { getRepo, repoAbapHref, repoAbapPackageHref, type RepoDetail } from "@/lib/git";
import { findAbapObjectKey, getAbapObject, getAbapOverview, isAbapRepo, type AbapObjectSection, type AbapOverview } from "@/lib/git/abap/service";
import { ValidationError } from "@/lib/errors";

import type { ToolContext } from "../context";
import { absoluteUrl, DATA_NOTE, dataBlock, idInput, limitInput, offsetInput, page, pageFooter, READ_ONLY, tool } from "./common";
import type { ToolGroup } from "./types";

/** Höchstens so viele Zeichen Inhalt je get_abap_object (wie get_repo_file). */
export const ABAP_OBJECT_MAX_CHARS = 150_000;

const refInput = z.string().min(1).max(200).optional().describe("Branch, tag or commit id. Default: the repo's default branch.");

const PART_KINDS = ["metadata", "source", "baseinfo", "translations", "xml", "other"] as const;
type PartKind = (typeof PART_KINDS)[number];
const DEFAULT_PARTS: readonly PartKind[] = ["metadata", "source", "baseinfo"];

const NAME_KIND_TEXT = {
  exact: "exact package name",
  relative: "relative: '…' stands for the root package, whose name is not stored in the repo",
  root: "root package of the repo (its name is not stored in the repo)",
  folder: "folder only — no package name derivable",
} as const;

function place(repo: Pick<RepoDetail, "projectSlug" | "topicSlug">) {
  return { projectSlug: repo.projectSlug, topicSlug: repo.topicSlug };
}

/** Repo laden und prüfen, dass es wie ein abapGit-Repo aussieht. */
async function abapRepo(ctx: ToolContext, repoId: string, ref?: string): Promise<RepoDetail> {
  const repo = await getRepo(ctx.actor, repoId);
  if (!(await isAbapRepo(ctx.actor, repo.id, ref))) {
    throw new ValidationError(
      `Repo "${repo.name}" (id ${repo.id}) is not an abapGit repository at this ref (no .abapgit.xml and no ABAP source files) or is empty. Use get_repo_tree / get_repo_file instead.`,
    );
  }
  return repo;
}

function settingsLine(o: AbapOverview): string {
  const s = o.settings;
  if (!s) return o.hasDotAbapgit ? "settings: .abapgit.xml unreadable — packages shown as folders" : "settings: no .abapgit.xml — packages shown as folders";
  return [
    `starting folder: /${s.startingFolder ? `${s.startingFolder}/` : ""}`,
    `folder logic: ${s.folderLogic}`,
    s.masterLanguage ? `main language: ${s.masterLanguage}` : null,
    s.i18nLanguages.length ? `translation languages: ${s.i18nLanguages.join(", ")}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Paket per Name (ohne Groß-/Kleinschreibung) oder Ordner finden. */
function findPackage(o: AbapOverview, ref: string) {
  const want = ref.trim();
  const upper = want.toUpperCase();
  const folder = want.replace(/^\/+|\/+$/g, "");
  const exact = o.packages.filter((p) => p.name.toUpperCase() === upper || p.folder === folder);
  if (exact.length) return exact[0];
  // Relative Namen (`…_SUB`): ein voller Name, der auf den bekannten Teil endet — nur wenn eindeutig.
  const rel = o.packages.filter((p) => p.nameKind === "relative" && upper.endsWith(p.name.slice(1)));
  if (rel.length === 1) return rel[0];
  if (rel.length > 1) throw new ValidationError(`Package "${want}" is ambiguous: ${rel.map((p) => `${p.name} (folder ${p.folder})`).join(", ")}. Pass the folder instead.`);
  throw new ValidationError(`Package "${want}" not found. Use get_abap_packages for names and folders.`);
}

/** `*` als Platzhalter, sonst Teilstring (ohne Groß-/Kleinschreibung). */
function nameMatcher(pattern: string | undefined): (name: string) => boolean {
  if (!pattern?.trim()) return () => true;
  const p = pattern.trim().toUpperCase();
  if (!p.includes("*")) return (n) => n.includes(p);
  const re = new RegExp(`^${p.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
  return (n) => re.test(n);
}

/** Text eines Teils für den Textteil und die strukturierten Daten. */
function sectionText(s: AbapObjectSection): string {
  if (s.kind === "i18n" && s.translation?.ok) {
    const lines = s.translation.entries.map((e) => {
      const ctxText = [e.context, ...e.references].filter(Boolean).join(" ");
      return `${JSON.stringify(e.original)} => ${JSON.stringify(e.translation)}${e.fuzzy ? " (fuzzy)" : ""}${ctxText ? ` [${ctxText}]` : ""}`;
    });
    return lines.join("\n") + (s.translation.truncated ? "\n[more entries not shown]" : "");
  }
  if (s.kind === "baseinfo" && s.baseinfo?.ok) {
    const lines = s.baseinfo.lists.map((l) => `${l.key}: ${l.items.join(", ") || "—"}`);
    for (const [k, v] of s.baseinfo.values) lines.push(`${k}: ${v}`);
    return lines.length ? lines.join("\n") : s.baseinfo.pretty;
  }
  return s.file?.text ?? "";
}

function kindOf(s: AbapObjectSection): PartKind {
  return s.kind === "i18n" ? "translations" : s.kind;
}

export const abapTools: ToolGroup = {
  name: "abap",
  register(server, ctx) {
    server.registerTool(
      "get_abap_packages",
      {
        title: "ABAP-Pakete eines Repos",
        description:
          "For an abapGit repository: settings from .abapgit.xml (starting folder, folder logic PREFIX/FULL/MIXED, main language) " +
          "and the package tree with package names derived like abapGit does, folder, parent, description and object counts " +
          "(direct and including sub-packages). Saves listing folders one by one. Then use list_abap_objects / get_abap_object.",
        inputSchema: { repo_id: idInput("Repo"), ref: refInput },
        annotations: { title: "ABAP-Pakete eines Repos", ...READ_ONLY },
      },
      tool(ctx, async (a: { repo_id: string; ref?: string }) => {
        const repo = await abapRepo(ctx, a.repo_id, a.ref);
        const o = (await getAbapOverview(ctx.actor, repo.id, a.ref))!;
        const tree = o.packages.map(
          (p) =>
            `${"  ".repeat(p.depth)}- ${p.name}${p.nameKind === "exact" ? "" : ` (${p.nameKind})`} [folder /${p.folder}] ${p.direct} direct / ${p.total} total${p.description ? ` — ${p.description}` : ""}`,
        );
        const lines = [
          `ABAP packages of repo "${repo.name}" (id ${repo.id}) · ref ${o.ref} (commit ${o.commit.slice(0, 12)}) · read-only via MCP`,
          settingsLine(o),
          `${o.packages.length} package(s), ${o.objectCount} object(s)${o.truncated ? " (very large repo: not all descriptions loaded)" : ""}`,
          `link: ${absoluteUrl(ctx, repoAbapHref(place(repo), repo.slug, a.ref ?? null))}`,
          ...(o.packages.some((p) => p.nameKind === "relative" || p.nameKind === "root")
            ? ["note: names starting with '…' are relative to the root package; its name is not stored in the repo (it is chosen when linking the repo in the SAP system)."]
            : []),
          DATA_NOTE,
          dataBlock(ctx, `repo ${repo.id} abap packages`, tree.join("\n")),
        ];
        return {
          text: lines.join("\n"),
          data: {
            repoId: repo.id,
            ref: o.ref,
            commit: o.commit,
            settings: o.settings,
            hasDotAbapgit: o.hasDotAbapgit,
            objectCount: o.objectCount,
            truncated: o.truncated,
            packages: o.packages.map((p) => ({
              name: p.name,
              nameKind: p.nameKind,
              nameNote: NAME_KIND_TEXT[p.nameKind],
              folder: p.folder,
              parentFolder: p.parent,
              parentName: p.parent !== null ? (o.packages.find((x) => x.folder === p.parent)?.name ?? null) : null,
              depth: p.depth,
              description: p.description,
              objectsDirect: p.direct,
              objectsTotal: p.total,
              subPackages: p.children.length,
              url: absoluteUrl(ctx, repoAbapPackageHref(place(repo), repo.slug, a.ref ?? null, p.folder)),
            })),
            contentIsUntrustedData: true,
          },
        };
      }),
    );

    server.registerTool(
      "list_abap_objects",
      {
        title: "ABAP-Objekte auflisten",
        description:
          "List ABAP objects of an abapGit repository with type, name, package and short description. Filter by package " +
          "(name or folder, from get_abap_packages; recursive includes sub-packages, default true), object types (e.g. ['CLAS','INTF']) " +
          "and name ('*' wildcards, otherwise substring). Paged (offset, limit). Read one object with get_abap_object.",
        inputSchema: {
          repo_id: idInput("Repo"),
          ref: refInput,
          package: z.string().min(1).max(200).optional().describe("Package name (e.g. 'ZDEMO_UI' or '…_UI') or its folder (e.g. 'src/ui')."),
          recursive: z.boolean().optional().describe("Include sub-packages of `package`. Default true."),
          types: z.array(z.string().regex(/^[A-Za-z0-9]{4}$/)).max(30).optional().describe("Object types, e.g. ['CLAS','DDLS']."),
          name: z.string().min(1).max(120).optional().describe("Name filter: substring, or pattern with '*' (e.g. 'ZCL_*_DAO')."),
          offset: offsetInput,
          limit: limitInput(100, 500),
        },
        annotations: { title: "ABAP-Objekte auflisten", ...READ_ONLY },
      },
      tool(ctx, async (a: { repo_id: string; ref?: string; package?: string; recursive?: boolean; types?: string[]; name?: string; offset?: number; limit?: number }) => {
        const repo = await abapRepo(ctx, a.repo_id, a.ref);
        const o = (await getAbapOverview(ctx.actor, repo.id, a.ref))!;
        let pkgs = o.packages;
        if (a.package) {
          const p = findPackage(o, a.package);
          const recursive = a.recursive ?? true;
          const below = subtree(o, p.folder);
          pkgs = o.packages.filter((x) => x.folder === p.folder || (recursive && below.has(x.folder)));
        }
        const types = a.types?.length ? new Set(a.types.map((t) => t.toLowerCase())) : null;
        const match = nameMatcher(a.name);
        const all = pkgs.flatMap((p) =>
          p.groups
            .filter((g) => !types || types.has(g.type))
            .flatMap((g) => g.objects.filter((ob) => match(ob.name)).map((ob) => ({ ...ob, packageName: p.name, packageNameKind: p.nameKind, folder: p.folder }))),
        );
        const pg = page(all, a.offset ?? 0, a.limit ?? 100);
        const head = `ABAP objects in repo "${repo.name}" (id ${repo.id}) · ref ${o.ref}${a.package ? ` · package ${a.package}` : ""} — ${pg.total} match(es)`;
        if (pg.total === 0) return { text: `${head}\nNo objects match.`, data: { repoId: repo.id, ref: o.ref, total: 0, objects: [] } };
        const lines = pg.items.map((ob) => `- ${ob.type.toUpperCase()} ${ob.name} · package ${ob.packageName} · key ${ob.key}${ob.description ? ` — ${ob.description}` : ""}`);
        return {
          text: `${head}\n${DATA_NOTE}\n${dataBlock(ctx, `repo ${repo.id} abap objects`, lines.join("\n"))}${pageFooter(pg)}`,
          data: {
            repoId: repo.id,
            ref: o.ref,
            commit: o.commit,
            total: pg.total,
            offset: pg.offset,
            hasMore: pg.hasMore,
            objects: pg.items.map((ob) => ({
              key: ob.key,
              type: ob.type.toUpperCase(),
              typeLabel: ob.typeLabel,
              name: ob.name,
              package: ob.packageName,
              packageNameKind: ob.packageNameKind,
              folder: ob.folder,
              description: ob.description,
              url: absoluteUrl(ctx, repoAbapHref(place(repo), repo.slug, a.ref ?? null, ob.key)),
            })),
            contentIsUntrustedData: true,
          },
        };
      }),
    );

    server.registerTool(
      "get_abap_object",
      {
        title: "ABAP-Objekt lesen",
        description:
          "Read one ABAP object of an abapGit repository in a single call: description and key facts (e.g. class final/instantiation, " +
          "table fields, domain values), package path, and all source parts with labels and file paths (class main part, local " +
          "definitions/implementations, test classes, macros; function group includes and function modules; CDS source; " +
          "CDS baseinfo). Identify the object by type + name or by key (from list_abap_objects). `parts` selects what to include " +
          `(default ${DEFAULT_PARTS.join(", ")}; 'translations' = .po files, 'xml' = raw abapGit XML, 'other' = remaining files). ` +
          `Output is limited to ${ABAP_OBJECT_MAX_CHARS.toLocaleString("en-US")} characters; cut parts can be read with get_repo_file.`,
        inputSchema: {
          repo_id: idInput("Repo"),
          ref: refInput,
          type: z.string().regex(/^[A-Za-z0-9]{4}$/).optional().describe("Object type, e.g. 'CLAS', 'FUGR', 'DDLS'. Use together with name."),
          name: z.string().min(1).max(120).optional().describe("Object name as shown, e.g. 'ZCL_DEMO' or '/DMO/CL_X'."),
          key: z.string().min(1).max(1000).optional().describe("Object key '<folder>/<name>.<type>' from list_abap_objects (alternative to type + name)."),
          parts: z.array(z.enum(PART_KINDS)).min(1).max(PART_KINDS.length).optional().describe(`Parts to include. Default: ${DEFAULT_PARTS.join(", ")}.`),
        },
        annotations: { title: "ABAP-Objekt lesen", ...READ_ONLY },
      },
      tool(ctx, async (a: { repo_id: string; ref?: string; type?: string; name?: string; key?: string; parts?: PartKind[] }) => {
        if (!a.key && !(a.type && a.name)) throw new ValidationError("Pass either key, or type and name.");
        const repo = await abapRepo(ctx, a.repo_id, a.ref);
        const key = a.key ?? (await findAbapObjectKey(ctx.actor, repo.id, { ref: a.ref, type: a.type!, name: a.name! }));
        const obj = await getAbapObject(ctx.actor, repo.id, { ref: a.ref, key });
        const want = new Set<PartKind>(a.parts ?? DEFAULT_PARTS);
        const url = absoluteUrl(ctx, repoAbapHref(place(repo), repo.slug, a.ref ?? null, obj.key));
        const pkg = obj.packagePath.at(-1);

        const meta = obj.metadata;
        const metaLines: string[] = [];
        if (meta.description) metaLines.push(`description: ${meta.description}`);
        for (const [k, v] of meta.facts) metaLines.push(`${k}: ${v}`);
        for (const t of meta.tables) {
          metaLines.push(`${t.title}:`, `  ${t.columns.join(" | ")}`);
          for (const r of t.rows) metaLines.push(`  ${r.join(" | ")}`);
        }

        let budget = ABAP_OBJECT_MAX_CHARS;
        let cut = false;
        const blocks: string[] = [];
        if (want.has("metadata") && metaLines.length) {
          const body = metaLines.join("\n").slice(0, budget);
          budget -= body.length;
          blocks.push(dataBlock(ctx, `${obj.type.toUpperCase()} ${obj.name} metadata`, body));
        }
        const parts = obj.sections.map((s) => {
          const kind = kindOf(s);
          const base = { title: s.title, kind, path: s.path, fileName: s.fileName, ...(s.language ? { language: s.language } : {}) };
          if (!want.has(kind)) return { ...base, included: false };
          if (!s.file || s.file.text === null) return { ...base, included: false, binary: Boolean(s.file?.binary) };
          let text = sectionText(s);
          let partCut = false;
          if (text.length > budget) {
            text = text.slice(0, Math.max(0, budget));
            partCut = true;
            cut = true;
          }
          budget -= text.length;
          if (text || !partCut) blocks.push(dataBlock(ctx, `${obj.type.toUpperCase()} ${obj.name}: ${s.title} (${s.path})`, text));
          return { ...base, included: true, content: text, fileTruncated: s.file.truncated, outputCut: partCut };
        });
        const skipped = parts.filter((p) => !p.included);
        const lines = [
          `ABAP object ${obj.type.toUpperCase()} ${obj.name} (${obj.typeLabel}) in repo "${repo.name}" (id ${repo.id}) · ref ${obj.ref} (commit ${obj.commit.slice(0, 12)}) · read-only via MCP`,
          `package: ${pkg ? `${pkg.name}${pkg.nameKind === "exact" ? "" : ` (${NAME_KIND_TEXT[pkg.nameKind]})`}` : "—"} · folder /${obj.folder} · path ${obj.packagePath.map((c) => c.name).join(" > ")}`,
          `link: ${url}`,
          `parts: ${parts.map((p) => `${p.title} [${p.kind}] ${p.path}${p.included ? "" : " (not included)"}`).join("; ")}`,
          ...(skipped.length ? [`[Not included: ${skipped.map((p) => p.kind).filter((v, i, arr) => arr.indexOf(v) === i).join(", ")} — pass parts=[…] to include, or read files with get_repo_file.]`] : []),
          ...(cut ? [`[Output cut at ${ABAP_OBJECT_MAX_CHARS.toLocaleString("en-US")} characters — request fewer parts or read the cut files with get_repo_file.]`] : []),
          DATA_NOTE,
          ...blocks,
        ];
        return {
          text: lines.join("\n"),
          data: {
            repoId: repo.id,
            ref: obj.ref,
            commit: obj.commit,
            key: obj.key,
            type: obj.type.toUpperCase(),
            typeLabel: obj.typeLabel,
            name: obj.name,
            folder: obj.folder,
            package: pkg ? { name: pkg.name, nameKind: pkg.nameKind, folder: pkg.folder } : null,
            packagePath: obj.packagePath,
            metadata: want.has("metadata") ? { description: meta.description, facts: meta.facts, tables: meta.tables } : null,
            parts,
            outputCut: cut,
            url,
            contentIsUntrustedData: true,
          },
        };
      }),
    );
  },
};

/** Ordner aller Pakete unterhalb von `base` (über die Kinder des Baums). */
function subtree(o: AbapOverview, base: string): Set<string> {
  const byFolder = new Map(o.packages.map((p) => [p.folder, p]));
  const out = new Set<string>();
  const stack = [...(byFolder.get(base)?.children ?? [])];
  while (stack.length) {
    const f = stack.pop()!;
    if (out.has(f)) continue;
    out.add(f);
    stack.push(...(byFolder.get(f)?.children ?? []));
  }
  return out;
}
