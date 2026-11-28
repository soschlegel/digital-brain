"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { SubmitButton } from "@/components/action-form";
import { claudeCodeCommand, CopyBlock } from "@/components/mcp-connect";
import type { ActionState } from "@/lib/action";

export type ScopeTarget = {
  projectId: string;
  projectName: string;
  /** Darf der Nutzer Inhalte am Projekt selbst lesen? */
  projectReadable: boolean;
  topics: Array<{ id: string; name: string }>;
};

function AccessSelect({ name, label }: { name: string; label: string }) {
  return (
    <select name={name} defaultValue="" className="input w-auto py-1" aria-label={label}>
      <option value="">—</option>
      <option value="READ">Lesen</option>
      <option value="WRITE">Schreiben</option>
    </select>
  );
}

/** Neuen API-Key anlegen; zeigt den Klartext genau einmal. */
export function NewKeyForm({
  action,
  targets,
  mcpUrl,
}: {
  action: (s: ActionState, f: FormData) => Promise<ActionState>;
  targets: ScopeTarget[];
  /** Adresse des MCP-Endpunkts — dann erscheint nach dem Anlegen der fertige Befehl für Claude Code. */
  mcpUrl?: string;
}) {
  const [state, formAction] = useActionState(action, { ok: false });
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) {
      ref.current?.reset();
      setCopied(false);
    }
  }, [state.seq, state.ok]);

  return (
    <div className="flex flex-col gap-4">
      {state.ok && state.secret && (
        <div className="rounded-md border border-accent-500 bg-accent-50 p-3" role="status">
          <p className="mb-2 text-sm font-medium">Neuer Key — wird nur jetzt angezeigt. Bitte sicher speichern:</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-surface px-2 py-1 text-sm" data-testid="new-api-key">
              {state.secret}
            </code>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                await navigator.clipboard.writeText(state.secret!);
                setCopied(true);
              }}
            >
              {copied ? "Kopiert" : "Kopieren"}
            </button>
          </div>
          {mcpUrl && (
            <div className="mt-3 text-sm">
              <p className="mb-1">Claude Code mit diesem Key verbinden:</p>
              <CopyBlock value={claudeCodeCommand(mcpUrl, state.secret)} label="Befehl" testId="new-api-key-command" />
            </div>
          )}
        </div>
      )}

      <form ref={ref} action={formAction} className="flex flex-col gap-3">
        <div>
          <label className="label" htmlFor="key-name">
            Name
          </label>
          <input id="key-name" name="name" required maxLength={100} className="input" placeholder="z. B. Claude Desktop" />
        </div>
        <div>
          <label className="label" htmlFor="key-expires">
            Gültig
          </label>
          <select id="key-expires" name="expires" defaultValue="90" className="input">
            <option value="30">30 Tage</option>
            <option value="90">90 Tage</option>
            <option value="365">1 Jahr</option>
            <option value="never">Unbegrenzt</option>
          </select>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="label">Zugriff</legend>
          <p className="muted">Ein Projekt-Recht gilt für alle Topics des Projekts. Ohne Auswahl hat der Key keinen Zugriff.</p>
          {targets.length === 0 && <p className="muted">Du hast noch keine Projekte.</p>}
          {targets.map((t) => (
            <div key={t.projectId} className="rounded-md border border-line p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">{t.projectName}</span>
                {t.projectReadable ? (
                  <AccessSelect name={`scope:p:${t.projectId}`} label={`Zugriff auf Projekt ${t.projectName}`} />
                ) : (
                  <span className="text-xs text-muted">nur einzelne Topics</span>
                )}
              </div>
              {t.topics.length > 0 && (
                <ul className="mt-2 flex flex-col gap-1 border-l border-line pl-3">
                  {t.topics.map((topic) => (
                    <li key={topic.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm">{topic.name}</span>
                      <AccessSelect name={`scope:t:${topic.id}`} label={`Zugriff auf Topic ${topic.name}`} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </fieldset>
        <div>
          <label className="label" htmlFor="key-transfer">
            Transfer (persönliche Ablage)
          </label>
          <select id="key-transfer" name="transfer" defaultValue="NONE" className="input">
            <option value="NONE">Aus</option>
            <option value="SEND">Ablegen (Texte an deine Geräte schicken)</option>
            <option value="READ_SEND">Lesen und ablegen</option>
          </select>
          <p className="muted mt-1 text-xs">
            Unabhängig von den Projekten oben. „Lesen“ gibt dem KI-Assistenten Einblick in alles, was du gerade in den Transfer gelegt hast.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton label="Key anlegen" />
          {state.error && (
            <span role="alert" className="text-sm text-danger">
              {state.error}
            </span>
          )}
        </div>
      </form>
    </div>
  );
}
