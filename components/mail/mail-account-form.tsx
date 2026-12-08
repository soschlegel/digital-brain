"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";

import { SubmitButton } from "@/components/action-form";
import type { ActionState } from "@/lib/action";

type Props = {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  /** Gespeicherte Angaben (ohne Passwort) oder null. */
  account: { id: string; label: string; host: string; port: number; username: string } | null;
};

/**
 * Formular „Prüfen und speichern“ (Server, Port, Benutzer, Passwort). Sendet
 * wie `ActionForm` selbst ab (React 19 setzte das Formular sonst nach jedem
 * Absenden zurück, auch nach einem Fehler). Das Passwortfeld ist immer leer
 * und wird nach Erfolg geleert: Das gespeicherte Passwort kommt nie zurück.
 */
export function MailAccountForm({ action, account }: Props) {
  const [state, formAction, pending] = useActionState(action, { ok: false });
  const [stale, setStale] = useState(false);
  const password = useRef<HTMLInputElement>(null);
  const showError = !!state.error && !stale;
  const showOk = state.ok && !!state.message && !stale;

  useEffect(() => {
    if (state.ok && password.current) password.current.value = "";
  }, [state.ok, state.seq]);

  return (
    <form
      action={formAction}
      className="flex flex-col gap-3"
      data-testid="mail-account-form"
      onChange={() => setStale(true)}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        setStale(false);
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      {account && <input type="hidden" name="id" value={account.id} />}
      <div>
        <label className="label" htmlFor="mail-label">
          Bezeichnung <span className="font-normal text-muted">(z. B. „Privat“ oder „Arbeit“)</span>
        </label>
        <input id="mail-label" name="label" className="input" maxLength={60} defaultValue={account?.label ?? ""} autoComplete="off" />
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <div>
          <label className="label" htmlFor="mail-host">
            IMAP-Server
          </label>
          <input
            id="mail-host"
            name="host"
            className="input"
            required
            maxLength={253}
            defaultValue={account?.host ?? ""}
            placeholder="imap.example.org"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
          />
        </div>
        <div>
          <label className="label" htmlFor="mail-port">
            Port
          </label>
          <input id="mail-port" name="port" type="number" inputMode="numeric" className="input" min={1} max={65535} required defaultValue={account?.port ?? 993} />
        </div>
      </div>
      <p className="-mt-1 text-xs text-muted">993 = verschlüsselt von Anfang an (empfohlen). 143 nur mit STARTTLS — ohne Verschlüsselung meldet sich die App nie an.</p>
      <div>
        <label className="label" htmlFor="mail-user">
          Benutzername <span className="font-normal text-muted">(meist die Mailadresse)</span>
        </label>
        <input
          id="mail-user"
          name="username"
          className="input"
          required
          maxLength={320}
          defaultValue={account?.username ?? ""}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
        />
      </div>
      <div>
        <label className="label" htmlFor="mail-password">
          Passwort bzw. App-Passwort
        </label>
        <input
          id="mail-password"
          ref={password}
          name="password"
          type="password"
          className="input"
          maxLength={1000}
          required={!account}
          autoComplete="new-password"
          placeholder={account ? "unverändert lassen" : ""}
        />
        {account && <p className="mt-1 text-xs text-muted">Leer lassen, um das gespeicherte zu behalten (nur bei gleichem Server, Port und Benutzernamen).</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton label="Prüfen und speichern" pending={pending} />
        {pending && <span className="text-sm text-muted">Verbindung wird geprüft …</span>}
        {showError && (
          <span role="alert" className="text-sm text-danger" data-testid="mail-account-error">
            {state.error}
          </span>
        )}
        {showOk && (
          <span role="status" className="text-sm text-muted" data-testid="mail-account-ok">
            {state.message}
          </span>
        )}
      </div>
    </form>
  );
}
