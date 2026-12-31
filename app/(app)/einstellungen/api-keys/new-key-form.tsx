"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { SubmitButton } from "@/components/action-form";
import { claudeCodeCommand, CopyBlock } from "@/components/mcp-connect";
import type { ActionState } from "@/lib/action";

import { FileFromUrlToggle, RepoWriteToggle, ScopePicker, TopicCreateToggle, TransferSelect } from "./scope-picker";
import type { ScopeTarget } from "./scopes";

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
  // „Kopiert“ gilt nur für den Key, bei dem geklickt wurde (Kennung seq).
  const [copiedSeq, setCopiedSeq] = useState<number | undefined>(undefined);
  const copied = copiedSeq !== undefined && copiedSeq === state.seq;
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) ref.current?.reset();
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
                setCopiedSeq(state.seq);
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
        <ScopePicker targets={targets} />
        <TopicCreateToggle id="key-topic-create" />
        <RepoWriteToggle id="key-repo-write" />
        <FileFromUrlToggle id="key-file-from-url" />
        <TransferSelect id="key-transfer" />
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
