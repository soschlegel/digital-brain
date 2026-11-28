"use client";

import { useState } from "react";

/**
 * „Mit KI-Assistenten verbinden“ auf der API-Key-Seite: MCP-Adresse und
 * kopierbare Beispiele für Claude Code, `.mcp.json`, Claude Desktop und den
 * Connector auf claude.ai (wie im Schwesterprojekt).
 *
 * claude.ai (Browser, Desktop, Handy) ruft Connectoren aus der Cloud auf und
 * meldet sich per OAuth an, nicht mit festem Header. Dafür braucht es ein
 * Gateway vor der App, das den Key auf einer Anmeldeseite entgegennimmt und
 * als `Authorization: Bearer …` weiterreicht; seine Adresse kommt aus
 * `MCP_CONNECTOR_URL` (nie fest im Repository).
 */
export function CopyBlock({ value, label, testId }: { value: string; label: string; testId?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <pre
        className="overflow-x-auto whitespace-pre-wrap break-all rounded-md border border-line bg-surface p-2 font-mono text-xs"
        aria-label={label}
        data-testid={testId}
      >
        {value}
      </pre>
      <button
        type="button"
        className="btn self-start"
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            },
            () => undefined,
          );
        }}
      >
        {copied ? "Kopiert" : `${label} kopieren`}
      </button>
    </div>
  );
}

/** Befehl für Claude Code; ohne Key mit Platzhalter. */
export function claudeCodeCommand(mcpUrl: string, key = "<dein API-Key>"): string {
  return `claude mcp add --transport http --scope user digital-brain ${mcpUrl} --header "Authorization: Bearer ${key}"`;
}

export function McpConnectGuide({ mcpUrl, connectorUrl }: { mcpUrl: string; connectorUrl: string | null }) {
  const mcpJson = JSON.stringify(
    { mcpServers: { "digital-brain": { type: "http", url: mcpUrl, headers: { Authorization: "Bearer ${DIGITAL_BRAIN_KEY}" } } } },
    null,
    2,
  );
  const desktopJson = JSON.stringify(
    {
      mcpServers: {
        "digital-brain": {
          command: "npx",
          args: ["-y", "mcp-remote", mcpUrl, "--header", "Authorization:${AUTH_HEADER}"],
          env: { AUTH_HEADER: "Bearer <dein API-Key>" },
        },
      },
    },
    null,
    2,
  );

  return (
    <section className="card flex flex-col gap-3" aria-labelledby="mcp-connect-title" data-testid="mcp-connect">
      <h2 id="mcp-connect-title" className="font-semibold">
        Mit KI-Assistenten verbinden
      </h2>
      <p className="text-sm muted">
        KI-Assistenten wie Claude greifen über das Model Context Protocol (MCP) auf Suche, Notizen, Dateien, Grafiken und Repos
        zu — mit genau den Rechten des Keys. Lege dafür oben einen Key an (Schreiben nur, wenn die KI auch anlegen und ändern
        soll).
      </p>
      <div className="flex flex-col gap-1 text-sm">
        <span className="font-medium">MCP-Adresse</span>
        <code className="break-all rounded bg-surface px-2 py-1 font-mono text-xs" data-testid="mcp-url">
          {mcpUrl}
        </code>
        <span className="text-xs muted">
          Anmeldung im HTTP-Header <code>Authorization: Bearer dbk_…</code> — nie in der Adresse.
        </span>
      </div>

      <details className="rounded-md border border-line p-3 text-sm" open>
        <summary className="cursor-pointer font-medium">Claude Code (Terminal, VS Code)</summary>
        <div className="mt-2 flex flex-col gap-2">
          <p>Einmal je Rechner im Terminal ausführen (Key einsetzen):</p>
          <CopyBlock value={claudeCodeCommand(mcpUrl)} label="Befehl" testId="mcp-claude-code" />
          <p className="text-xs muted">
            <code>claude mcp list</code> zeigt danach „digital-brain … Connected“. Der Key steht dann in deiner
            Benutzerkonfiguration von Claude Code (<code>~/.claude.json</code>). Entfernen: <code>claude mcp remove digital-brain --scope user</code>{" "}
            und den Key hier widerrufen.
          </p>
        </div>
      </details>

      <details className="rounded-md border border-line p-3 text-sm">
        <summary className="cursor-pointer font-medium">Projektdatei .mcp.json</summary>
        <div className="mt-2 flex flex-col gap-2">
          <p>
            Für ein Projekt in Claude Code. Der Key kommt aus der Umgebungsvariable <code>DIGITAL_BRAIN_KEY</code> — so gerät er
            nicht ins Repository.
          </p>
          <CopyBlock value={mcpJson} label=".mcp.json" testId="mcp-json" />
        </div>
      </details>

      <details className="rounded-md border border-line p-3 text-sm">
        <summary className="cursor-pointer font-medium">Claude Desktop (über mcp-remote)</summary>
        <div className="mt-2 flex flex-col gap-2">
          <p>
            In <code>claude_desktop_config.json</code> eintragen (braucht Node.js), dann Claude Desktop neu starten. Kein
            Leerzeichen nach <code>Authorization:</code>; bei einer <code>http://</code>-Adresse (nicht localhost) zusätzlich{" "}
            <code>&quot;--allow-http&quot;</code> an die <code>args</code> hängen.
          </p>
          <CopyBlock value={desktopJson} label="Konfiguration" testId="mcp-desktop" />
        </div>
      </details>

      <details className="rounded-md border border-line p-3 text-sm">
        <summary className="cursor-pointer font-medium">claude.ai, Claude Desktop und Handy (Connector)</summary>
        <div className="mt-2 flex flex-col gap-2">
          <p>
            Ein „Custom Connector“ wird einmal auf claude.ai eingerichtet (<strong>Customize → Connectors → „+ Add“ → „Add custom
            connector“</strong>) und steht dann auch in Claude Desktop und der Handy-App zur Verfügung. claude.ai ruft ihn aus der
            Cloud auf (öffentlich per HTTPS erreichbar) und meldet sich per OAuth an — dafür steht ein Gateway vor der App, auf
            dessen Anmeldeseite du deinen Key einfügst.
          </p>
          {connectorUrl ? (
            <>
              <p>Adresse für den Connector:</p>
              <CopyBlock value={connectorUrl} label="Connector-Adresse" testId="mcp-connector-url" />
            </>
          ) : (
            <p className="muted" data-testid="mcp-connector-missing">
              Für diese Installation ist keine Connector-Adresse hinterlegt — ein Administrator trägt sie unter „Verwaltung →
              Adresse des KI-Connectors“ ein.
            </p>
          )}
          <p className="text-xs muted">Im Chat den Connector „Digital Brain“ über „+“ bzw. das Werkzeug-Symbol einschalten.</p>
        </div>
      </details>
    </section>
  );
}
