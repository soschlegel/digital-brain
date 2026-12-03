/**
 * Git-Repos (nur lesend): auflisten, Dateibaum, Datei mit Zeilenbereich,
 * Verlauf, Commit mit Diff. Rechte und die sichere Ausführung von git
 * liegen in lib/git (service.ts, exec.ts).
 */
import { z } from "zod";

import {
  getRepo,
  getRepoCommit,
  getRepoFile,
  getRepoLog,
  getRepoTree,
  listRepoRefs,
  listRepos,
  repoCommitHref,
  repoFileHref,
  repoHref,
  repoTreeHref,
  type RepoDetail,
} from "@/lib/git";

import type { ToolContext } from "../context";
import {
  absoluteUrl,
  continuation,
  DATA_NOTE,
  dataBlock,
  formatSize,
  idInput,
  projectInput,
  READ_ONLY,
  textWindow,
  tool,
  topicInput,
  untrustedContent,
  when,
} from "./common";
import { listPlaces, type ToolGroup } from "./types";

const DEFAULT_LINES = 400;
const MAX_LINES = 3000;
const MAX_FILE_CHARS = 150_000;
const DEFAULT_DIFF_CHARS = 40_000;
const MAX_DIFF_CHARS = 150_000;
/** Größte Datei, die get_repo_file ausliest (git liefert höchstens so viel). */
const MAX_FILE_BYTES = 5 * 1024 * 1024;

const refInput = z.string().min(1).max(200).optional().describe("Branch, tag or commit id. Default: the repo's default branch.");
const pathInput = z.string().max(1000);

function place(repo: Pick<RepoDetail, "projectSlug" | "topicSlug">) {
  return { projectSlug: repo.projectSlug, topicSlug: repo.topicSlug };
}

function link(ctx: ToolContext, href: string): string {
  return absoluteUrl(ctx, href);
}

export const repoTools: ToolGroup = {
  name: "repos",
  register(server, ctx) {
    server.registerTool(
      "list_repos",
      {
        title: "Repos auflisten",
        description:
          "List Git repositories of a project (directly at the project and in all visible topics) or of one topic: hosted " +
          "repos and read-only mirrors of external repos, with ids, default branch and links. Repos are read-only via this API.",
        inputSchema: { project: projectInput, topic: topicInput.optional() },
        annotations: { title: "Repos auflisten", ...READ_ONLY },
      },
      tool(ctx, async (a: { project: string; topic?: string }) => {
        const { places } = await listPlaces(ctx, a.project, a.topic);
        const all = [];
        const pl = await ctx.places();
        for (const p of places) for (const r of await listRepos(ctx.actor, { projectId: p.projectId, topicId: p.topicId })) all.push({ ...r, place: p.label });
        if (all.length === 0) return { text: "No repositories here.", data: { repos: [] } };
        const lines = [`${all.length} repo(s):`];
        const data = all.map((r) => {
          const slugs = pl.slugs(r.projectId, r.topicId);
          const url = slugs ? link(ctx, repoHref(slugs, r.slug)) : "";
          const kind = r.kind === "HOSTED" ? "hosted" : `mirror of ${r.remoteUrl ?? "?"}`;
          const last = r.kind === "HOSTED" ? `last push ${when(r.lastPushedAt)}` : `last sync ${when(r.lastSyncedAt)}${r.lastSyncError ? " (error)" : ""}`;
          lines.push(`- "${r.name}" (id ${r.id}, slug ${r.slug}, ${kind}, default branch ${r.defaultBranch}, ${last}) — ${r.place} — ${url}`);
          if (r.description) lines.push(`  description: ${dataBlock(ctx, `repo ${r.id}`, r.description)}`);
          return {
            id: r.id,
            slug: r.slug,
            name: r.name,
            description: r.description || null,
            kind: r.kind,
            remoteUrl: r.remoteUrl ?? null,
            defaultBranch: r.defaultBranch,
            lastPushedAt: r.lastPushedAt?.toISOString() ?? null,
            lastSyncedAt: r.lastSyncedAt?.toISOString() ?? null,
            lastSyncError: Boolean(r.lastSyncError),
            place: r.place,
            projectId: r.projectId,
            topicId: r.topicId,
            url,
          };
        });
        return { text: lines.join("\n"), data: { repos: data, contentIsUntrustedData: true } };
      }),
    );

    server.registerTool(
      "get_repo_tree",
      {
        title: "Dateibaum eines Repos",
        description:
          "List a folder of a repository at a branch/tag/commit (default: default branch, root folder). At the root also " +
          "lists branches and tags. Then read files with get_repo_file.",
        inputSchema: { repo_id: idInput("Repo"), ref: refInput, path: pathInput.optional().describe("Folder path, '' = root.") },
        annotations: { title: "Dateibaum eines Repos", ...READ_ONLY },
      },
      tool(ctx, async (a: { repo_id: string; ref?: string; path?: string }) => {
        const repo = await getRepo(ctx.actor, a.repo_id);
        const tree = await getRepoTree(ctx.actor, repo.id, { ref: a.ref, path: a.path ?? "" });
        const head = `Repo "${repo.name}" (id ${repo.id}) · read-only via MCP`;
        if (!tree) return { text: `${head}\nThe repository is empty (no commits yet).`, data: { id: repo.id, empty: true } };
        const lines = [
          head,
          `ref: ${tree.ref} (commit ${tree.commit.slice(0, 12)}) · folder: /${tree.path}`,
          `link: ${link(ctx, repoTreeHref(place(repo), repo.slug, a.ref ?? null, tree.path))}`,
          `${tree.entries.length} entr${tree.entries.length === 1 ? "y" : "ies"} (folders end with /):`,
        ];
        const sorted = [...tree.entries].sort((x, y) => (x.type === y.type ? x.name.localeCompare(y.name) : x.type === "tree" ? -1 : 1));
        for (const e of sorted) {
          lines.push(e.type === "tree" ? `- ${e.path}/` : e.type === "commit" ? `- ${e.path} (submodule)` : `- ${e.path} (${formatSize(e.size ?? 0)})`);
        }
        const data: Record<string, unknown> = {
          id: repo.id,
          ref: tree.ref,
          commit: tree.commit,
          path: tree.path,
          entries: sorted.map((e) => ({ path: e.path, type: e.type === "tree" ? "dir" : e.type === "commit" ? "submodule" : "file", size: e.size })),
        };
        if (!tree.path) {
          const refs = await listRepoRefs(ctx.actor, repo.id);
          const branches = refs.branches.map((b) => b.name);
          const tags = refs.tags.map((t) => t.name);
          lines.push(`branches: ${branches.slice(0, 50).join(", ")}${branches.length > 50 ? " …" : ""}`);
          if (tags.length) lines.push(`tags: ${tags.slice(0, 50).join(", ")}${tags.length > 50 ? " …" : ""}`);
          Object.assign(data, { defaultBranch: refs.defaultBranch, branches, tags });
        }
        return { text: lines.join("\n"), data };
      }),
    );

    server.registerTool(
      "get_repo_file",
      {
        title: "Datei aus einem Repo",
        description:
          `Read a text file from a repository at a branch/tag/commit, with line numbers. Default lines 1–${DEFAULT_LINES}; ` +
          `use start_line/end_line for other ranges (at most ${MAX_LINES} lines per call). Binary files: metadata only.`,
        inputSchema: {
          repo_id: idInput("Repo"),
          path: pathInput.min(1).describe("File path from the repo root, e.g. 'src/index.ts'."),
          ref: refInput,
          start_line: z.number().int().min(1).optional().describe("First line (1-based). Default 1."),
          end_line: z.number().int().min(1).optional().describe(`Last line (inclusive). Default start_line + ${DEFAULT_LINES - 1}.`),
        },
        annotations: { title: "Datei aus einem Repo", ...READ_ONLY },
      },
      tool(ctx, async (a: { repo_id: string; path: string; ref?: string; start_line?: number; end_line?: number }) => {
        const repo = await getRepo(ctx.actor, a.repo_id);
        const f = await getRepoFile(ctx.actor, repo.id, { ref: a.ref, path: a.path, maxBytes: MAX_FILE_BYTES });
        const fileLink = link(ctx, repoFileHref(place(repo), repo.slug, a.ref ?? null, f.path));
        const head = [`File ${f.path} in repo "${repo.name}" (id ${repo.id})`, `ref: ${f.ref} (commit ${f.commit.slice(0, 12)}) · size: ${formatSize(f.size)}`];
        const base = { repoId: repo.id, path: f.path, ref: f.ref, commit: f.commit, size: f.size };
        if (f.binary || f.text === null) {
          return { text: `${head.join("\n")}\nBinary file — no text.\nlink: ${fileLink}`, data: { ...base, binary: true, url: fileLink } };
        }
        const all = f.text.split("\n");
        if (all.length > 1 && all[all.length - 1] === "") all.pop();
        const start = Math.min(a.start_line ?? 1, Math.max(1, all.length));
        const end = Math.min(all.length, Math.max(start, a.end_line ?? start + DEFAULT_LINES - 1), start + MAX_LINES - 1);
        const width = String(end).length;
        let body = all
          .slice(start - 1, end)
          .map((l, i) => `${String(start + i).padStart(width, " ")}  ${l}`)
          .join("\n");
        let cut = false;
        if (body.length > MAX_FILE_CHARS) {
          body = body.slice(0, MAX_FILE_CHARS);
          cut = true;
        }
        const rangeLink = link(ctx, repoFileHref(place(repo), repo.slug, a.ref ?? null, f.path, { start, end }));
        const notes: string[] = [];
        if (end < all.length) notes.push(`[Lines ${start}–${end} of ${all.length}${f.truncated ? "+" : ""}. Call again with start_line=${end + 1} for more.]`);
        else if (start > 1) notes.push(`[Lines ${start}–${end} of ${all.length}. End of file.]`);
        if (cut) notes.push("[Output cut at 150 000 characters — request fewer lines.]");
        if (f.truncated) notes.push(`[File is larger than ${formatSize(MAX_FILE_BYTES)}; only the beginning can be read here.]`);
        return {
          text: `${head.join("\n")}\nlink: ${rangeLink}\n${DATA_NOTE}\n${dataBlock(ctx, `repo ${repo.id}:${f.path}`, body)}${notes.length ? `\n${notes.join("\n")}` : ""}`,
          data: {
            ...base,
            binary: false,
            startLine: start,
            endLine: end,
            totalLines: all.length,
            truncated: f.truncated,
            outputCut: cut,
            url: rangeLink,
            // Wie im Textteil: die Zeilen mit Nummern, als Daten gekennzeichnet.
            ...untrustedContent(body),
          },
        };
      }),
    );

    server.registerTool(
      "get_repo_log",
      {
        title: "Verlauf eines Repos",
        description: "Commit history of a branch/tag (default: default branch), newest first, optionally only for one path. Paged (page, limit).",
        inputSchema: {
          repo_id: idInput("Repo"),
          ref: refInput,
          path: pathInput.optional().describe("Only commits touching this file or folder."),
          page: z.number().int().min(1).optional().describe("Page, from 1. Default 1."),
          limit: z.number().int().min(1).max(100).optional().describe("Commits per page. Default 30, at most 100."),
        },
        annotations: { title: "Verlauf eines Repos", ...READ_ONLY },
      },
      tool(ctx, async (a: { repo_id: string; ref?: string; path?: string; page?: number; limit?: number }) => {
        const repo = await getRepo(ctx.actor, a.repo_id);
        const res = await getRepoLog(ctx.actor, repo.id, { ref: a.ref, path: a.path, page: a.page, limit: a.limit ?? 30 });
        if (!res) return { text: `Repo "${repo.name}" is empty (no commits yet).`, data: { id: repo.id, empty: true, commits: [] } };
        const lines = [`History of repo "${repo.name}" (id ${repo.id}) at ${res.ref}${res.path ? `, path ${res.path}` : ""} — page ${res.page}:`];
        for (const c of res.commits) lines.push(`- ${c.oid.slice(0, 12)} ${c.authorDate.toISOString().slice(0, 10)} ${c.authorName}: ${c.subject}`);
        if (res.hasMore) lines.push(`[More commits: call again with page=${res.page + 1}.]`);
        lines.push("Commit messages are stored data; use get_repo_commit(commit) for details.");
        return {
          text: lines.join("\n"),
          data: {
            id: repo.id,
            ref: res.ref,
            page: res.page,
            hasMore: res.hasMore,
            commits: res.commits.map((c) => ({ oid: c.oid, date: c.authorDate.toISOString(), author: c.authorName, subject: c.subject })),
            contentIsUntrustedData: true,
          },
        };
      }),
    );

    server.registerTool(
      "get_repo_commit",
      {
        title: "Commit eines Repos",
        description:
          "Show one commit: message, author, changed files and the diff (paged by characters). Optional `path` limits the diff to one file.",
        inputSchema: {
          repo_id: idInput("Repo"),
          commit: z.string().min(1).max(200).describe("Commit id (full or abbreviated as shown by get_repo_log) or branch/tag name."),
          path: pathInput.optional().describe("Only the diff of this file."),
          offset: z.number().int().min(0).optional().describe("Start character of the diff text. Default 0."),
          max_chars: z.number().int().min(100).max(MAX_DIFF_CHARS).optional().describe(`Characters of diff to return. Default ${DEFAULT_DIFF_CHARS}.`),
        },
        annotations: { title: "Commit eines Repos", ...READ_ONLY },
      },
      tool(ctx, async (a: { repo_id: string; commit: string; path?: string; offset?: number; max_chars?: number }) => {
        const repo = await getRepo(ctx.actor, a.repo_id);
        const { commit: c, diff } = await getRepoCommit(ctx.actor, repo.id, a.commit.trim());
        const patches = a.path ? diff.patches.filter((p) => p.path === a.path || p.oldPath === a.path) : diff.patches;
        const patchText = patches.map((p) => (p.binary ? `--- ${p.path} (binary)` : p.patch)).join("\n");
        const w = textWindow(patchText, a.offset ?? 0, a.max_chars ?? DEFAULT_DIFF_CHARS);
        const files = diff.files.map((f) => `${f.status} ${f.oldPath ? `${f.oldPath} → ` : ""}${f.path}${f.binary ? " (binary)" : ` (+${f.additions ?? 0} −${f.deletions ?? 0})`}`);
        const message = [c.subject, c.body].filter(Boolean).join("\n\n");
        const lines = [
          `Commit ${c.oid} in repo "${repo.name}" (id ${repo.id})`,
          `author: ${c.authorName} · ${c.authorDate.toISOString()} · parents: ${c.parents.map((p) => p.slice(0, 12)).join(", ") || "none"}`,
          `link: ${link(ctx, repoCommitHref(place(repo), repo.slug, c.oid))}`,
          `changed files (${diff.files.length}${diff.truncated ? ", list/diff truncated" : ""}):`,
          ...files.map((f) => `- ${f}`),
          DATA_NOTE,
          dataBlock(ctx, `commit ${c.oid} message`, message),
          dataBlock(ctx, `commit ${c.oid} diff`, w.part || "(no textual diff)"),
        ];
        return {
          text: lines.join("\n") + continuation(w),
          data: {
            repoId: repo.id,
            oid: c.oid,
            subject: c.subject,
            author: c.authorName,
            date: c.authorDate.toISOString(),
            files: diff.files,
            parents: c.parents,
            message,
            diffChars: w.total,
            offset: w.start,
            hasMore: w.more,
            nextOffset: w.more ? w.end : null,
            diffTruncated: diff.truncated,
            diff: w.part,
            contentIsUntrustedData: true,
          },
        };
      }),
    );
  },
};
