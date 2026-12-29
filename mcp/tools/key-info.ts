/**
 * `get_key_info`: Mit welchem API-Key arbeitet diese Verbindung? Immer
 * sichtbar (auch für reine Lese-Keys). Liest bei jedem Aufruf frisch aus der
 * Datenbank (lib/auth/api-keys.ts `getOwnApiKeyInfo`) — nur den eigenen Key,
 * nie Hash oder Klartext. Name, Projekt- und Topic-Namen stammen von Nutzern
 * und werden als Daten gekennzeichnet. Dazu die laufende Version der App,
 * damit ein Assistent prüfen kann, ob ein Release angekommen ist.
 */
import { getOwnApiKeyInfo } from "@/lib/auth/api-keys";
import { appVersion } from "@/lib/version";

import { DATA_NOTE, dataBlock, READ_ONLY, tool, when } from "./common";
import type { ToolGroup } from "./types";

const TRANSFER_WORD = { NONE: "none", SEND: "send only", READ_SEND: "read and send" } as const;

export const keyInfoTools: ToolGroup = {
  name: "key-info",
  register(server, ctx) {
    server.registerTool(
      "get_key_info",
      {
        title: "Verwendeter API-Key",
        description:
          "Tell which Digital Brain API key this connection uses: its current name (as set in the web app) and public " +
          "prefix, created / expires / last used, transfer access, whether it may create topics, commit to repos and load files from addresses, its scopes (project or " +
          "project › topic with read/write) and the user it acts for. Also names the running version of Digital Brain (id of the newest release, e.g. 2026-12-29.6). Read fresh on every call. Never returns the secret.",
        inputSchema: {},
        annotations: { title: "Verwendeter API-Key", ...READ_ONLY },
      },
      tool(ctx, async () => {
        const k = await getOwnApiKeyInfo(ctx.actor);
        const version = appVersion();
        const scopes = k.scopes.map((s) => ({
          place: s.project ? s.project.name : s.topic ? `${s.topic.project.name} › ${s.topic.name}` : "?",
          kind: s.project ? "project" : "topic",
          projectId: s.project?.id ?? null,
          topicId: s.topic?.id ?? null,
          access: s.access === "WRITE" ? "write" : "read",
          available: s.available,
        }));
        const scopeText = scopes.length
          ? scopes.map((s) => `- ${s.place} (${s.kind}): ${s.access}${s.available ? "" : " — no longer effective (the user lost access there)"}`).join("\n")
          : "(none)";
        const lines = [
          `This connection uses the API key named:`,
          dataBlock(ctx, "api key name", k.name),
          `prefix: ${k.prefix} (public start of the key, shown next to the name in Settings › API keys)`,
          `acts for (role ${k.user.role}):`,
          dataBlock(ctx, "api key user", `${k.user.name ?? k.user.email} <${k.user.email}>`),
          `created: ${when(k.createdAt)} · expires: ${k.expiresAt ? when(k.expiresAt) : "never"} · last used: ${when(k.lastUsedAt)}`,
          `transfer access: ${TRANSFER_WORD[k.transferAccess]} · may create topics: ${k.topicCreate ? "yes" : "no"} · may commit to repos: ${k.repoWrite ? "yes" : "no"} · may load files from addresses: ${k.fileFromUrl ? "yes" : "no"}`,
          `Digital Brain version: ${version ?? "unknown"}`,
          `scopes:`,
          DATA_NOTE,
          dataBlock(ctx, "api key scopes", scopeText),
        ];
        return {
          text: lines.join("\n"),
          data: {
            name: k.name,
            prefix: k.prefix,
            createdAt: k.createdAt.toISOString(),
            expiresAt: k.expiresAt?.toISOString() ?? null,
            lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
            transferAccess: k.transferAccess,
            topicCreate: k.topicCreate,
            repoWrite: k.repoWrite,
            fileFromUrl: k.fileFromUrl,
            appVersion: version,
            scopes,
            user: { name: k.user.name, email: k.user.email, role: k.user.role },
            // Name des Keys, Projekt- und Topic-Namen stammen von Nutzern.
            contentIsUntrustedData: true,
          },
        };
      }),
    );
  },
};
