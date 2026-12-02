/**
 * Werkzeuge: Sicherung nach GitHub (lib/github-backup).
 *
 * - `get_github_backup_status` (lesen): hinterlegtes Ziel und Stand des
 *   letzten Laufs eines Projekts/Topics.
 * - `backup_to_github` (schreiben: WRITE-Scope und wirksamer EDITOR am Ort):
 *   stößt NUR den Lauf des hinterlegten Ziels an („übertrage das nach
 *   GitHub“). Ziel und Token sind über MCP weder sichtbar (nur Repo-Name und
 *   Stand) noch änderbar — eingerichtet wird ausschließlich in der
 *   Web-Oberfläche.
 */
import { getGithubBackup, requestGithubBackup, type GithubBackupTargetView } from "@/lib/github-backup/service";

import type { ToolContext } from "../context";
import { projectInput, READ_ONLY, tool, topicInput, when } from "./common";
import { targetPlace, type ToolGroup } from "./types";

const STATE_TEXT = { idle: "idle", queued: "queued", running: "running" } as const;

function lastRunText(t: GithubBackupTargetView): string {
  if (t.status === "NEVER") return "Last run: never.";
  if (t.status === "FAILED") return `Last run ${when(t.lastRunAt)}: FAILED — ${t.lastError ?? "unknown error"}`;
  const result = t.lastChanged ? `new commit ${t.lastCommit?.slice(0, 10) ?? "—"}` : `no changes (commit ${t.lastCommit?.slice(0, 10) ?? "—"})`;
  const skipped = t.lastSkippedCount ? ` ${t.lastSkippedCount} file(s) over 100 MB were left out.` : "";
  return `Last run ${when(t.lastRunAt)}: OK, ${result}.${skipped}`;
}

function targetData(t: GithubBackupTargetView) {
  return {
    repo: t.label,
    branch: t.branch,
    state: t.state,
    status: t.status,
    lastRunAt: t.lastRunAt?.toISOString() ?? null,
    lastSuccessAt: t.lastSuccessAt?.toISOString() ?? null,
    lastCommit: t.lastCommit,
    lastChanged: t.lastChanged,
    lastError: t.lastError,
    skippedFiles: t.lastSkippedCount,
  };
}

const placeSchema = {
  project: projectInput,
  topic: topicInput.optional().describe("Topic id or slug; omit for the project itself (a project backup includes all topics the configuring person may read)."),
};

export const githubBackupTools: ToolGroup = {
  name: "github-backup",
  register(server, ctx: ToolContext) {
    server.registerTool(
      "get_github_backup_status",
      {
        title: "Stand der GitHub-Sicherung",
        description:
          "Show whether a project or topic is backed up to a private GitHub repository (configured in the web app) and the result of the " +
          "last backup run: time, commit, error, files left out. Never shows or changes the token.",
        inputSchema: placeSchema,
        annotations: { title: "Stand der GitHub-Sicherung", ...READ_ONLY },
      },
      tool(ctx, async (a: { project: string; topic?: string }) => {
        const place = await targetPlace(ctx, a.project, a.topic);
        const view = await getGithubBackup(ctx.actor, place);
        if (!view.target) {
          return { text: `No GitHub backup is configured for ${place.label}. A manager sets it up in the web app (overview of the project/topic).`, data: { configured: false } };
        }
        const t = view.target;
        return {
          text: `${place.label} is backed up to the private GitHub repo ${t.label} (branch ${t.branch}). Run state: ${STATE_TEXT[t.state]}. ${lastRunText(t)}`,
          data: { configured: true, canRun: view.canRun, ...targetData(t) },
        };
      }),
    );

    if (!ctx.allowWrite) return;

    server.registerTool(
      "backup_to_github",
      {
        title: "Nach GitHub sichern",
        description:
          "Start the backup of a project or topic to its configured private GitHub repository (one-way copy, the app stays the source of truth). " +
          "Needs write access at that place. Only triggers the run of the target configured in the web app — it cannot choose or change the " +
          "repository or token. Runs in the background; if a run is already queued or running, no second one is started. Check the result " +
          "with get_github_backup_status after a while.",
        inputSchema: placeSchema,
        annotations: { title: "Nach GitHub sichern", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      },
      tool(
        ctx,
        async (a: { project: string; topic?: string }) => {
          const place = await targetPlace(ctx, a.project, a.topic);
          const r = await requestGithubBackup(ctx.actor, place);
          const t = r.target;
          const head = r.queued
            ? `Backup of ${place.label} to ${t.label} (branch ${t.branch}) is queued.`
            : `A backup of ${place.label} to ${t.label} is already ${t.state === "running" ? "running" : "queued"} — no second run started.`;
          return {
            text: `${head} ${lastRunText(t)} Check the new result with get_github_backup_status in a little while.`,
            data: { queued: r.queued, ...targetData(t) },
          };
        },
        { write: true },
      ),
    );
  },
};
