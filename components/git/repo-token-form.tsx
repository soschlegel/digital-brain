"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { SubmitButton } from "@/components/action-form";
import { CopyBlock } from "@/components/mcp-connect";
import type { ActionState } from "@/lib/action";

/**
 * Clone-Befehl mit dem Token in der Adresse — für Umgebungen ohne
 * Passwortabfrage (Cloud-Sitzung eines Assistenten). Der Benutzername ist
 * beliebig; „token“ macht den Zweck lesbar.
 */
export function cloneCommandWithToken(cloneUrl: string, secret: string): string {
  const m = /^(https?:\/\/)(.*)$/i.exec(cloneUrl);
  return m ? `git clone ${m[1]}token:${secret}@${m[2]}` : `git clone ${cloneUrl}`;
}

/** Neues Zugriffstoken anlegen; zeigt den Klartext genau einmal mit fertigem Clone-Befehl. */
export function NewRepoTokenForm({
  action,
  cloneUrl,
  canWrite,
  isMirror,
}: {
  action: (s: ActionState, f: FormData) => Promise<ActionState>;
  cloneUrl: string;
  /** Darf ein Schreib-Token anlegen (EDITOR, eigenes Repo, nicht archiviert). */
  canWrite: boolean;
  isMirror: boolean;
}) {
  const [state, formAction] = useActionState(action, { ok: false });
  const [copiedSeq, setCopiedSeq] = useState<number | undefined>(undefined);
  const copied = copiedSeq !== undefined && copiedSeq === state.seq;
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state.seq, state.ok]);

  return (
    <div className="flex flex-col gap-3">
      {state.ok && state.secret && (
        <div className="flex flex-col gap-2 rounded-md border border-accent-500 bg-accent-50 p-3" role="status" data-testid="new-repo-token-box">
          <p className="text-sm font-medium">Neues Token — wird nur jetzt angezeigt. Bitte sicher speichern:</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-surface px-2 py-1 text-sm" data-testid="new-repo-token">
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
          <p className="text-sm">
            Als Passwort nutzen: <code className="text-xs">git clone {cloneUrl}</code>, bei der Abfrage Benutzername beliebig, Passwort = dieses Token.
          </p>
          <p className="text-sm">Ohne Passwortabfrage (z. B. in der Cloud-Sitzung eines KI-Assistenten):</p>
          <CopyBlock value={cloneCommandWithToken(cloneUrl, state.secret)} label="Clone-Befehl" testId="new-repo-token-command" />
          <p className="text-xs text-muted">
            So steht das Token in der Adresse und damit in <code>.git/config</code> des Klons. Es gilt nur für dieses Repo, nur für Git und läuft von selbst
            ab.
          </p>
        </div>
      )}

      <form ref={ref} action={formAction} className="flex flex-col gap-3" data-testid="new-repo-token-form">
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="repo-token-name">
              Name
            </label>
            <input id="repo-token-name" name="name" required maxLength={100} className="input" placeholder="z. B. Cloud-Sitzung" />
          </div>
          <div>
            <label className="label" htmlFor="repo-token-access">
              Recht
            </label>
            <select id="repo-token-access" name="access" defaultValue="READ" className="input">
              <option value="READ">Lesen (clone, fetch)</option>
              {canWrite && <option value="WRITE">Schreiben (auch push)</option>}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="repo-token-days">
              Gültig
            </label>
            <select id="repo-token-days" name="days" defaultValue="30" className="input">
              <option value="1">1 Tag</option>
              <option value="7">7 Tage</option>
              <option value="30">30 Tage</option>
              <option value="90">90 Tage</option>
              <option value="365">1 Jahr</option>
            </select>
          </div>
        </div>
        {!canWrite && (
          <p className="text-xs text-muted">
            {isMirror ? "Für Spiegel gibt es nur Lese-Tokens." : "Schreib-Tokens kann anlegen, wer dieses Repo bearbeiten darf."}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton label="Token anlegen" />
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
