"use client";

import { useActionState, useState } from "react";

import { ActionForm, SubmitButton } from "@/components/action-form";
import type { ActionState } from "@/lib/action";

import type { CodesActionState } from "@/app/mfa/types";

export type PendingSetup = { secret: string; secretDisplay: string; qrDataUrl: string };

/** Eingabefeld für einen 6-stelligen Code aus der Authenticator-App. */
export function TotpCodeInput({ id, label = "Code aus der App" }: { id: string; label?: string }) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        name="code"
        required
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9 ]{6,7}"
        maxLength={7}
        enterKeyHint="go"
        className="input w-40 font-mono tracking-widest"
        placeholder="123456"
      />
    </div>
  );
}

/** Wiederherstellungscodes — nur jetzt sichtbar. */
export function RecoveryCodeList({ codes, doneHref, doneLabel }: { codes: string[]; doneHref?: string; doneLabel?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-3 rounded-md border border-accent-500 bg-accent-50 p-3" role="status">
      <p className="text-sm font-medium">
        Deine Wiederherstellungscodes — werden nur jetzt angezeigt. Jeder Code gilt einmal, falls du keinen Zugriff auf die App hast. Bitte
        sicher aufbewahren.
      </p>
      <ul className="grid grid-cols-2 gap-1 font-mono text-sm" data-testid="recovery-codes">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn"
          onClick={async () => {
            await navigator.clipboard.writeText(codes.join("\n"));
            setCopied(true);
          }}
        >
          {copied ? "Kopiert" : "Kopieren"}
        </button>
        {doneHref && (
          // Volle Navigation, damit die Seite den neuen Zustand frisch lädt.
          <a href={doneHref} className="btn-primary">
            {doneLabel ?? "Weiter"}
          </a>
        )}
      </div>
    </div>
  );
}

/**
 * Einrichtung: starten (Secret erzeugen), QR-Code und Secret zeigen, mit
 * einem Code bestätigen, danach die Wiederherstellungscodes einmal zeigen.
 */
export function TotpSetupPanel({
  pending,
  startAction,
  confirmAction,
  doneHref,
  doneLabel,
}: {
  pending: PendingSetup | null;
  startAction: (s: ActionState) => Promise<ActionState>;
  confirmAction: (s: CodesActionState, f: FormData) => Promise<CodesActionState>;
  doneHref: string;
  doneLabel?: string;
}) {
  const [state, formAction] = useActionState(confirmAction, { ok: false });

  if (state.ok && state.codes) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm font-medium" data-testid="mfa-enabled-message">
          MFA ist eingerichtet.
        </p>
        <RecoveryCodeList codes={state.codes} doneHref={doneHref} doneLabel={doneLabel} />
      </div>
    );
  }

  if (!pending) {
    return (
      <ActionForm action={startAction} submitLabel="Einrichtung starten" className="flex flex-col gap-3">
        <p className="muted">Du brauchst eine Authenticator-App (z. B. Aegis, 2FAS, Google oder Microsoft Authenticator).</p>
      </ActionForm>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm">
        <li>QR-Code mit der Authenticator-App scannen oder das Secret abtippen.</li>
        <li>Den angezeigten 6-stelligen Code eingeben.</li>
      </ol>
      <div className="flex flex-wrap items-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- Data-URL, serverseitig erzeugt */}
        <img src={pending.qrDataUrl} alt="QR-Code für die Authenticator-App" width={180} height={180} className="rounded bg-white p-1" />
        <div className="flex flex-col gap-1">
          <span className="label">Secret zum Abtippen</span>
          <code className="break-all rounded bg-bg px-2 py-1 text-sm" data-testid="totp-secret" data-secret={pending.secret}>
            {pending.secretDisplay}
          </code>
          <span className="text-xs text-muted">SHA-1, 6 Stellen, 30 Sekunden</span>
        </div>
      </div>
      <form action={formAction} className="flex flex-col gap-3">
        <TotpCodeInput id="setup-code" />
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton label="Bestätigen" />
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

/** Code eingeben → neue Wiederherstellungscodes anzeigen. */
export function RegenerateCodesForm({ action }: { action: (s: CodesActionState, f: FormData) => Promise<CodesActionState> }) {
  const [state, formAction] = useActionState(action, { ok: false });
  return (
    <div className="flex flex-col gap-3">
      {state.ok && state.codes && <RecoveryCodeList codes={state.codes} />}
      <form action={formAction} className="flex flex-col gap-3">
        <TotpCodeInput id="regenerate-code" />
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton label="Neue Codes erzeugen" className="btn" />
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
