import type { Metadata } from "next";
import { headers } from "next/headers";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { formatDateTime } from "@/components/labels";
import { McpConnectGuide } from "@/components/mcp-connect";
import { atLeast, listVisibleProjects } from "@/lib/access";
import { keyUsable } from "@/lib/auth/api-key-format";
import { listApiKeys } from "@/lib/auth/api-keys";
import { requirePageActor } from "@/lib/auth/session";
import { effectiveConnectorUrl } from "@/lib/settings/connector";
import { publicBaseUrl } from "@/mcp/context";

import { createApiKeyAction, revokeApiKeyAction } from "./actions";
import { NewKeyForm, type ScopeTarget } from "./new-key-form";

export const metadata: Metadata = { title: "API-Keys" };

const TRANSFER_LABEL = { NONE: "aus", SEND: "ablegen", READ_SEND: "lesen und ablegen" } as const;

/** Öffentliche Adresse des MCP-Endpunkts (AUTH_URL, sonst aus der Anfrage). */
async function mcpEndpoint(): Promise<string> {
  const base = publicBaseUrl();
  if (base) return `${base}/api/mcp`;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  const proto = h.get("x-forwarded-proto") ?? "http";
  return `${proto}://${host}/api/mcp`;
}

export default async function ApiKeysPage() {
  const actor = await requirePageActor();
  const [keys, projects, mcpUrl, connector] = await Promise.all([listApiKeys(actor), listVisibleProjects(actor), mcpEndpoint(), effectiveConnectorUrl()]);
  const targets: ScopeTarget[] = projects.map((v) => ({
    projectId: v.project.id,
    projectName: v.project.name,
    projectReadable: atLeast(v.role, "VIEWER"),
    topics: v.topics.map((t) => ({ id: t.id, name: t.name })),
  }));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">API-Keys</h1>
          <HelpLink to="apiKeys" />
        </div>
        <p className="muted">
          Für KI-Assistenten (MCP) und Git. Ein Key darf nie mehr als du selbst — und nur, was du ihm hier freigibst.
        </p>
      </div>

      <section className="card flex flex-col gap-3">
        <h2 className="font-semibold">Deine Keys</h2>
        {keys.length === 0 ? (
          <p className="muted">Noch keine Keys.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line" data-testid="api-key-list">
            {keys.map((k) => {
              const usable = keyUsable(k);
              return (
                <li key={k.id} className="flex flex-wrap items-start gap-3 py-3" data-testid={`api-key-${k.name}`}>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {k.name}{" "}
                      <code className="text-xs text-muted">{k.prefix}…</code>{" "}
                      {!usable && <span className="text-xs text-danger">{k.revokedAt ? "widerrufen" : "abgelaufen"}</span>}
                    </p>
                    <p className="text-xs text-muted">
                      Angelegt {formatDateTime(k.createdAt)} · Läuft ab {k.expiresAt ? formatDateTime(k.expiresAt) : "nie"} · Zuletzt
                      genutzt {formatDateTime(k.lastUsedAt)}
                    </p>
                    <p className="mt-1 text-xs">
                      {k.scopes
                        .map((s) => {
                          const what = s.project ? `Projekt ${s.project.name}` : s.topic ? `Topic ${s.topic.project.name} / ${s.topic.name}` : "?";
                          return `${what}: ${s.access === "WRITE" ? "Schreiben" : "Lesen"}`;
                        })
                        .join(" · ") || "Kein Projekt"}
                    </p>
                    <p className="text-xs" data-testid="api-key-transfer">
                      Transfer: {TRANSFER_LABEL[k.transferAccess]}
                    </p>
                  </div>
                  {usable && (
                    <ActionForm
                      action={revokeApiKeyAction.bind(null, k.id)}
                      submitLabel="Widerrufen"
                      submitClassName="btn-danger"
                      className="flex items-center gap-2"
                      confirm={`Key „${k.name}“ widerrufen? Programme mit diesem Key verlieren sofort den Zugriff.`}
                    >
                      {null}
                    </ActionForm>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card max-w-2xl">
        <h2 className="mb-3 font-semibold">Neuer Key</h2>
        <NewKeyForm action={createApiKeyAction} targets={targets} mcpUrl={mcpUrl} />
      </section>

      <McpConnectGuide mcpUrl={mcpUrl} connectorUrl={connector} />
    </div>
  );
}
