import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Fragment } from "react";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { formatDateTime } from "@/components/labels";
import { McpConnectGuide } from "@/components/mcp-connect";
import { keyUsable } from "@/lib/auth/api-key-format";
import { listApiKeys, type ApiKeyView } from "@/lib/auth/api-keys";
import { requirePageActor } from "@/lib/auth/session";
import { effectiveConnectorUrl } from "@/lib/settings/connector";
import { publicBaseUrl } from "@/mcp/context";

import { createApiKeyAction, deleteApiKeyAction, deleteInactiveApiKeysAction, revokeApiKeyAction } from "./actions";
import { NewKeyForm } from "./new-key-form";
import { ACCESS_LABEL, groupScopes } from "./scopes";
import { scopeTargets } from "./targets";

export const metadata: Metadata = { title: "API-Keys" };

const TRANSFER_LABEL = { SEND: "Transfer ablegen", READ_SEND: "Transfer lesen und ablegen" } as const;

/** Öffentliche Adresse des MCP-Endpunkts (AUTH_URL, sonst aus der Anfrage). */
async function mcpEndpoint(): Promise<string> {
  const base = publicBaseUrl();
  if (base) return `${base}/api/mcp`;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  const proto = h.get("x-forwarded-proto") ?? "http";
  return `${proto}://${host}/api/mcp`;
}

/** Eine Zeile Rechte, etwa „Schreiben: Garten, Haus / Küche“; ohne Ziele entfällt sie. */
function ScopeLine({ label, names, testId, className }: { label: string; names: string[]; testId: string; className?: string }) {
  if (names.length === 0) return null;
  return (
    <p className={className} data-testid={testId}>
      {label}: {names.join(", ")}
    </p>
  );
}

function KeyItem({ k }: { k: ApiKeyView }) {
  const usable = keyUsable(k);
  const scopes = groupScopes(k.scopes);
  const extras = [
    k.transferAccess !== "NONE" && { id: "api-key-transfer", text: TRANSFER_LABEL[k.transferAccess] },
    k.topicCreate && { id: "api-key-topic-create", text: "Topics anlegen" },
    k.repoWrite && { id: "api-key-repo-write", text: "Commits in Repos" },
    k.fileFromUrl && { id: "api-key-file-from-url", text: "Dateien von Adressen laden" },
  ].filter((e) => e !== false);

  return (
    // Schmal: Angaben über die volle Breite, die Knöpfe rechtsbündig
    // darunter — nebeneinander drückten sie den Text in eine
    // schmale Spalte. Breit: Angaben links, Knöpfe rechts.
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-3" data-testid={`api-key-${k.name}`}>
      <div className="min-w-0 text-xs [overflow-wrap:anywhere] sm:flex-1">
        <p className="text-base font-medium">
          {k.name} <code className="text-xs text-muted">{k.prefix}…</code>{" "}
          {!usable && <span className="text-xs text-danger">{k.revokedAt ? "widerrufen" : "abgelaufen"}</span>}
        </p>
        <p className="text-muted">
          Angelegt {formatDateTime(k.createdAt)} · Läuft ab {k.expiresAt ? formatDateTime(k.expiresAt) : "nie"} · Zuletzt genutzt{" "}
          {formatDateTime(k.lastUsedAt)}
        </p>
        <div className="mt-1" data-testid="api-key-scopes">
          <ScopeLine label={ACCESS_LABEL.WRITE} names={scopes.write} testId="api-key-write" />
          <ScopeLine label={ACCESS_LABEL.READ} names={scopes.read} testId="api-key-read" />
          <ScopeLine label="Kein Zugriff mehr" names={scopes.lost} testId="api-key-lost" className="text-danger" />
          {k.scopes.length === 0 && <p>Kein Projekt</p>}
        </div>
        {extras.length > 0 && (
          <p data-testid="api-key-extras">
            Zusätzlich:{" "}
            {extras.map((e, i) => (
              <Fragment key={e.id}>
                {i > 0 && " · "}
                <span data-testid={e.id}>{e.text}</span>
              </Fragment>
            ))}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 sm:shrink-0">
        {!k.revokedAt && (
          <Link href={`/einstellungen/api-keys/${k.id}`} className="btn" aria-label={`Key „${k.name}“ bearbeiten`}>
            Bearbeiten
          </Link>
        )}
        {usable ? (
          <ActionForm
            action={revokeApiKeyAction.bind(null, k.id)}
            submitLabel="Widerrufen"
            submitClassName="btn-danger"
            className="flex items-center gap-2"
            confirm={`Key „${k.name}“ widerrufen? Programme mit diesem Key verlieren sofort den Zugriff.`}
          >
            {null}
          </ActionForm>
        ) : (
          <ActionForm
            action={deleteApiKeyAction.bind(null, k.id)}
            submitLabel="Löschen"
            submitClassName="btn-danger"
            className="flex items-center gap-2"
            confirm={
              `Key „${k.name}“ endgültig löschen? Das lässt sich nicht rückgängig machen.` +
              (k.revokedAt ? "" : " Der Key ist nur abgelaufen: Über „Bearbeiten“ könntest du ihn mit einer neuen Laufzeit wieder aktivieren.")
            }
          >
            {null}
          </ActionForm>
        )}
      </div>
    </li>
  );
}

/** Rückfrage vor „Alle inaktiven löschen“: nennt die Zahl und was sich noch reaktivieren ließe. */
function deleteAllQuestion(inactive: ApiKeyView[]): string {
  const n = inactive.length;
  const expired = inactive.filter((k) => !k.revokedAt).length;
  const question = `${n === 1 ? "1 inaktiven Key" : `Alle ${n} inaktiven Keys`} endgültig löschen? Das lässt sich nicht rückgängig machen.`;
  if (expired === 0) return question;
  return `${question} ${expired === 1 ? "1 Key ist nur abgelaufen und ließe" : `${expired} Keys sind nur abgelaufen und ließen`} sich über „Bearbeiten“ wieder aktivieren.`;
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

  const active = keys.filter((k) => keyUsable(k));
  const inactive = keys.filter((k) => !keyUsable(k));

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
        ) : active.length === 0 ? (
          <p className="muted">Keine aktiven Keys.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line" data-testid="api-key-list">
            {active.map((k) => (
              <KeyItem key={k.id} k={k} />
            ))}
          </ul>
        )}
        {inactive.length > 0 && (
          // Offen, wenn gerade ein inaktiver Key gespeichert wurde — sonst stünde die Rückmeldung ohne ihn da.
          <details className="rounded-md border border-line px-3 py-2" open={saved ? !keyUsable(saved) : undefined} data-testid="inactive-api-keys">
            <summary className="cursor-pointer text-sm font-medium">Inaktive Keys ({inactive.length})</summary>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 flex-1 basis-56 text-xs text-muted">
                Widerrufene und abgelaufene Keys funktionieren nicht mehr. Löschen ist endgültig. Abgelaufene kannst du stattdessen über
                „Bearbeiten“ wieder aktivieren.
              </p>
              <ActionForm
                action={deleteInactiveApiKeysAction.bind(null, inactive.map((k) => k.id))}
                submitLabel="Alle inaktiven löschen"
                submitClassName="btn-danger"
                className="flex items-center gap-2"
                confirm={deleteAllQuestion(inactive)}
              >
                {null}
              </ActionForm>
            </div>
            <ul className="mt-1 flex flex-col divide-y divide-line" data-testid="inactive-api-key-list">
              {inactive.map((k) => (
                <KeyItem key={k.id} k={k} />
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="card">
        <h2 className="mb-3 font-semibold">Neuer Key</h2>
        <NewKeyForm action={createApiKeyAction} targets={targets} mcpUrl={mcpUrl} />
      </section>

      <McpConnectGuide mcpUrl={mcpUrl} connectorUrl={connector} />
    </div>
  );
}
