import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { formatDateTime } from "@/components/labels";
import { McpConnectGuide } from "@/components/mcp-connect";
import { keyUsable } from "@/lib/auth/api-key-format";
import { listApiKeys } from "@/lib/auth/api-keys";
import { requirePageActor } from "@/lib/auth/session";
import { effectiveConnectorUrl } from "@/lib/settings/connector";
import { publicBaseUrl } from "@/mcp/context";

import { createApiKeyAction, revokeApiKeyAction } from "./actions";
import { NewKeyForm } from "./new-key-form";
import { ACCESS_LABEL } from "./scope-picker";
import { scopeLabel, scopeTargets } from "./targets";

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

export default async function ApiKeysPage({ searchParams }: { searchParams: Promise<{ gespeichert?: string }> }) {
  const actor = await requirePageActor();
  const [keys, targets, mcpUrl, connector, query] = await Promise.all([
    listApiKeys(actor),
    scopeTargets(actor),
    mcpEndpoint(),
    effectiveConnectorUrl(),
    searchParams,
  ]);
  // Rückmeldung nach „Key bearbeiten“ (Weiterleitung aus updateApiKeyAction).
  const saved = query.gespeichert ? keys.find((k) => k.id === query.gespeichert) : undefined;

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
        {saved && (
          <p role="status" className="rounded-md border border-accent-500 bg-accent-50 p-2 text-sm" data-testid="api-key-saved">
            Key „{saved.name}“ gespeichert. Die Änderungen gelten ab sofort; der Key selbst bleibt gleich.
          </p>
        )}
        {keys.length === 0 ? (
          <p className="muted">Noch keine Keys.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line" data-testid="api-key-list">
            {keys.map((k) => {
              const usable = keyUsable(k);
              return (
                // Schmal: Angaben über die volle Breite, die Knöpfe rechtsbündig
                // darunter — nebeneinander drückten sie den Text in eine
                // schmale Spalte. Breit: Angaben links, Knöpfe rechts.
                <li key={k.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-start" data-testid={`api-key-${k.name}`}>
                  <div className="min-w-0 sm:flex-1">
                    <p className="font-medium [overflow-wrap:anywhere]">
                      {k.name}{" "}
                      <code className="text-xs text-muted">{k.prefix}…</code>{" "}
                      {!usable && <span className="text-xs text-danger">{k.revokedAt ? "widerrufen" : "abgelaufen"}</span>}
                    </p>
                    <p className="flex flex-col text-xs text-muted sm:block">
                      <span>Angelegt {formatDateTime(k.createdAt)}</span>
                      <span className="max-sm:hidden"> · </span>
                      <span>Läuft ab {k.expiresAt ? formatDateTime(k.expiresAt) : "nie"}</span>
                      <span className="max-sm:hidden"> · </span>
                      <span>Zuletzt genutzt {formatDateTime(k.lastUsedAt)}</span>
                    </p>
                    {k.scopes.length === 0 ? (
                      <p className="mt-1 text-xs">Kein Projekt</p>
                    ) : (
                      <ul className="mt-1 flex flex-col text-xs" data-testid="api-key-scopes">
                        {k.scopes.map((s) => (
                          <li key={scopeLabel(s)} className={s.available ? undefined : "text-muted"}>
                            {scopeLabel(s)}: {ACCESS_LABEL[s.access]}
                            {!s.available && <span className="text-danger"> — kein Zugriff mehr</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="text-xs" data-testid="api-key-transfer">
                      Transfer: {TRANSFER_LABEL[k.transferAccess]}
                    </p>
                    {k.topicCreate && (
                      <p className="text-xs" data-testid="api-key-topic-create">
                        Darf Topics anlegen
                      </p>
                    )}
                    {k.repoWrite && (
                      <p className="text-xs" data-testid="api-key-repo-write">
                        Darf in Repos schreiben (Commits)
                      </p>
                    )}
                    {k.fileFromUrl && (
                      <p className="text-xs" data-testid="api-key-file-from-url">
                        Darf Dateien von Adressen laden
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2 sm:shrink-0">
                    {!k.revokedAt && (
                      <Link href={`/einstellungen/api-keys/${k.id}`} className="btn" aria-label={`Key „${k.name}“ bearbeiten`}>
                        Bearbeiten
                      </Link>
                    )}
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
                  </div>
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
