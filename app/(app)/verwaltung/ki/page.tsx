import type { Metadata } from "next";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { formatDateTime } from "@/components/labels";
import { EndpointFields } from "@/components/llm/endpoint-fields";
import { requireAdminPage } from "@/lib/auth/session";
import { unavailableUntil } from "@/lib/llm/availability";
import { listEndpoints, type EndpointView } from "@/lib/llm/endpoints";
import { LOCATION_LABEL, PROVIDER_LABEL } from "@/lib/llm/rules";
import { displayHost } from "@/lib/llm/url";

import { createEndpointAction, deleteEndpointAction, testEndpointAction, updateEndpointAction } from "./actions";

export const metadata: Metadata = { title: "KI-Endpunkte" };

const n = (v: number) => v.toLocaleString("de-DE");

function Status({ e }: { e: EndpointView }) {
  const until = unavailableUntil(e);
  if (!e.enabled) return <span className="text-muted">ausgeschaltet</span>;
  if (until)
    return (
      <span className="text-danger">
        nicht erreichbar — nächster Versuch ab {formatDateTime(until)}
        {e.lastError ? ` (${e.lastError})` : ""}
      </span>
    );
  if (e.lastErrorAt && (!e.lastOkAt || e.lastErrorAt > e.lastOkAt)) return <span className="text-danger">letzter Fehler {formatDateTime(e.lastErrorAt)}: {e.lastError}</span>;
  if (e.lastOkAt) return <span>erreichbar (zuletzt {formatDateTime(e.lastOkAt)})</span>;
  return <span className="text-muted">noch nicht geprüft</span>;
}

function Usage({ e }: { e: EndpointView }) {
  const u = e.usage;
  if (!u) return <p className="text-xs text-muted">Noch kein Verbrauch.</p>;
  return (
    <table className="w-full text-xs" data-testid="llm-usage">
      <thead>
        <tr className="text-left text-muted">
          <th className="font-normal">Verbrauch</th>
          <th className="font-normal">Anfragen</th>
          <th className="font-normal">Fehler</th>
          <th className="font-normal">Token ein / aus (ca.)</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>heute</td>
          <td>{n(u.today.requests)}</td>
          <td>{n(u.today.errors)}</td>
          <td>
            {n(u.today.inputTokens)} / {n(u.today.outputTokens)}
          </td>
        </tr>
        <tr>
          <td>30 Tage</td>
          <td>{n(u.last30.requests)}</td>
          <td>{n(u.last30.errors)}</td>
          <td>
            {n(u.last30.inputTokens)} / {n(u.last30.outputTokens)}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/** Administration der LLM-Endpunkte (nur Admins). Zuweisen tun die Verwalter je Projekt bzw. Topic. */
export default async function LlmEndpointsPage() {
  const actor = await requireAdminPage();
  const endpoints = await listEndpoints(actor);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">KI-Endpunkte</h1>
          <HelpLink to="kiEndpunkte" />
        </div>
        <p className="muted max-w-2xl">
          Sprachmodelle, die Fragen in der Suche beantworten und Inhalte im Hintergrund zusammenfassen können — etwa ein lokales Modell auf
          einem Rechner im eigenen Netz (Ollama, LM Studio) oder Claude als fremder Dienst. Standard ist „keine KI“: Ein Endpunkt wirkt nur an
          Projekten und Topics, denen ihn ein Verwalter ausdrücklich zuweist. Ist er nicht erreichbar, funktioniert alles andere unverändert;
          Zusammenfassungen holt der Server nach, sobald er wieder antwortet.
        </p>
      </div>

      {endpoints.length === 0 && <p className="muted">Noch keine KI-Endpunkte eingerichtet.</p>}

      <ul className="flex flex-col gap-4" data-testid="llm-endpoints">
        {endpoints.map((e) => (
          <li key={e.id} className="card flex max-w-2xl flex-col gap-3" data-testid="llm-endpoint" data-name={e.name}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold break-all">{e.name}</h2>
              <span className={`rounded px-2 py-0.5 text-xs ${e.location === "EXTERNAL" ? "bg-danger/10 text-danger" : "bg-bg text-muted"}`} data-testid="llm-location">
                {LOCATION_LABEL[e.location]}
              </span>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted">Schnittstelle</dt>
              <dd>{PROVIDER_LABEL[e.provider]}</dd>
              <dt className="text-muted">Adresse</dt>
              <dd className="break-all">{displayHost(e.baseUrl)}</dd>
              <dt className="text-muted">Modell</dt>
              <dd className="break-all">{e.model}</dd>
              <dt className="text-muted">Transkription</dt>
              <dd data-testid="llm-transcription">
                {e.supportsTranscription ? `ja (Modell ${e.transcriptionModel || e.model}, bis ${e.transcriptionMaxMb} MB je Anfrage)` : "nein"}
              </dd>
              <dt className="text-muted">Schlüssel</dt>
              <dd data-testid="llm-key-state">{e.hasApiKey ? "gesetzt" : "nicht gesetzt"}</dd>
              <dt className="text-muted">Status</dt>
              <dd data-testid="llm-status">
                <Status e={e} />
              </dd>
              <dt className="text-muted">Genutzt von</dt>
              <dd data-testid="llm-place-count">
                {e.placeCount === 1 ? "1 Ort" : `${e.placeCount} Orten`}
                {e.selectable ? "" : " · nur von Admins wählbar"}
              </dd>
            </dl>
            <Usage e={e} />
            <ActionForm action={testEndpointAction.bind(null, e.id)} submitLabel="Verbindung testen" submitClassName="btn" resetOnSuccess={false}>
              {null}
            </ActionForm>
            <details>
              <summary className="cursor-pointer text-sm text-accent-700 max-md:min-h-11">Bearbeiten</summary>
              <div className="mt-3">
                <ActionForm action={updateEndpointAction.bind(null, e.id)} submitLabel="Speichern" resetOnSuccess={false}>
                  <EndpointFields idPrefix={`llm-${e.id}`} current={e} />
                </ActionForm>
              </div>
            </details>
            <ActionForm
              action={deleteEndpointAction.bind(null, e.id)}
              submitLabel="Endpunkt löschen"
              submitClassName="btn-danger"
              confirm={
                e.placeCount
                  ? `KI-Endpunkt „${e.name}“ löschen? Er wird von ${e.placeCount} Orten genutzt — diese stehen danach auf „keine KI-Auswertung“. Vorhandene Kurzfassungen bleiben.`
                  : `KI-Endpunkt „${e.name}“ löschen?`
              }
            >
              {null}
            </ActionForm>
          </li>
        ))}
      </ul>

      <section className="card flex max-w-2xl flex-col gap-3" data-testid="llm-new">
        <h2 className="font-semibold">Neuer KI-Endpunkt</h2>
        <p className="text-sm text-muted">
          Anleitung für ein lokales Modell auf einem Windows-Rechner: docs/betrieb/lokales-llm.md im Repository. Der API-Schlüssel wird verschlüsselt
          gespeichert und nie wieder angezeigt.
        </p>
        <ActionForm action={createEndpointAction} submitLabel="Endpunkt anlegen">
          <EndpointFields idPrefix="llm-new" />
        </ActionForm>
      </section>
    </div>
  );
}
