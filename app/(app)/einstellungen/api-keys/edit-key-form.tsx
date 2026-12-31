"use client";

import Link from "next/link";
import { startTransition, useActionState } from "react";

import type { ActionState } from "@/lib/action";
import type { TransferAccess } from "@/lib/access/types";

import { FileFromUrlToggle, RepoWriteToggle, ScopePicker, TopicCreateToggle, TransferSelect } from "./scope-picker";
import type { LostScope, ScopeTarget } from "./scopes";

/** Vorhandenen Key bearbeiten: dieselbe Auswahl wie beim Anlegen, vorausgewählt. */
export function EditKeyForm({
  action,
  targets,
  name,
  expiryLabel,
  expired,
  selected,
  lost,
  transfer,
  topicCreate,
  repoWrite,
  fileFromUrl,
}: {
  action: (s: ActionState, f: FormData) => Promise<ActionState>;
  targets: ScopeTarget[];
  name: string;
  /** Text der Option „unverändert“, z. B. „Unverändert (bis 01.03.2027)“. */
  expiryLabel: string;
  expired: boolean;
  selected: Readonly<Record<string, "READ" | "WRITE">>;
  lost: LostScope[];
  transfer: TransferAccess;
  topicCreate: boolean;
  repoWrite: boolean;
  fileFromUrl: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, { ok: false });

  return (
    <form
      className="flex flex-col gap-3"
      // Ohne das automatische Zurücksetzen von <form action>: bei einer
      // Fehlermeldung bleibt die Auswahl stehen, statt auf den alten Stand zu springen.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <div className="rounded-md border border-accent-500 bg-accent-50 p-3 text-sm" role="note">
        Der Key selbst bleibt gleich — Programme, die ihn benutzen, musst du nicht ändern. Die Änderungen gelten sofort, beim nächsten
        Aufruf.
      </div>
      <div>
        <label className="label" htmlFor="edit-key-name">
          Name
        </label>
        <input id="edit-key-name" name="name" required maxLength={100} defaultValue={name} className="input" />
      </div>
      <div>
        <label className="label" htmlFor="edit-key-expires">
          Gültig
        </label>
        <select id="edit-key-expires" name="expires" defaultValue="keep" className="input">
          <option value="keep">{expiryLabel}</option>
          <option value="30">30 Tage ab heute</option>
          <option value="90">90 Tage ab heute</option>
          <option value="365">1 Jahr ab heute</option>
          <option value="never">Unbegrenzt</option>
        </select>
        {expired && (
          <p className="mt-1 text-xs text-danger">Dieser Key ist abgelaufen. Mit einer neuen Laufzeit gilt er wieder.</p>
        )}
      </div>
      <ScopePicker targets={targets} selected={selected} lost={lost} />
      <TopicCreateToggle id="edit-key-topic-create" checked={topicCreate} />
      <RepoWriteToggle id="edit-key-repo-write" checked={repoWrite} />
      <FileFromUrlToggle id="edit-key-file-from-url" checked={fileFromUrl} />
      <TransferSelect id="edit-key-transfer" value={transfer} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? "…" : "Änderungen speichern"}
        </button>
        <Link href="/einstellungen/api-keys" className="btn">
          Abbrechen
        </Link>
        {state.error && (
          <span role="alert" className="text-sm text-danger">
            {state.error}
          </span>
        )}
      </div>
    </form>
  );
}
