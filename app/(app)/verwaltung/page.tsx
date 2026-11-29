import type { Metadata } from "next";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { formatDateTime, USER_ROLE_LABEL, USER_STATUS_LABEL } from "@/components/labels";
import { isMfaRequired } from "@/lib/auth/mfa-settings";
import { CONNECTOR_URL_MAX, envConnectorUrl, storedConnectorUrl } from "@/lib/settings/connector";
import { getOperator, OPERATOR_ADDRESS_MAX, OPERATOR_NAME_MAX } from "@/lib/settings/operator";
import { requireAdminPage } from "@/lib/auth/session";
import { listUsers } from "@/lib/users/service";

import { googleCalendarAvailability } from "@/lib/calendar/google/config";

import {
  inviteUserAction,
  resetUserMfaAction,
  setCalendarEnabledAction,
  setConnectorUrlAction,
  setMfaRequiredAction,
  setOperatorAction,
  setUserBlockedAction,
  setUserRoleAction,
} from "./actions";

export const metadata: Metadata = { title: "Verwaltung" };

export default async function AdminPage() {
  const actor = await requireAdminPage();
  const [users, mfaRequired, storedConnector, calendar, operator] = await Promise.all([
    listUsers(actor),
    isMfaRequired(),
    storedConnectorUrl(),
    googleCalendarAvailability(),
    getOperator(),
  ]);
  const envConnector = envConnectorUrl();
  const selfHasMfa = Boolean(users.find((u) => u.id === actor.userId)?.totpEnabledAt);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Verwaltung</h1>
          <HelpLink to="verwaltung" />
        </div>
        <p className="muted">Nur eingeladene Nutzer können sich anmelden (GitHub oder Google mit derselben E-Mail).</p>
      </div>

      <section className="card flex max-w-xl flex-col gap-3">
        <h2 className="font-semibold">Zwei-Faktor-Anmeldung (MFA)</h2>
        <p className="text-sm" data-testid="mfa-required-status">
          {mfaRequired
            ? "MFA ist für alle Pflicht. Wer sie noch nicht hat, richtet sie bei der nächsten Anmeldung ein."
            : "MFA ist freiwillig."}
        </p>
        {mfaRequired ? (
          <ActionForm action={setMfaRequiredAction.bind(null, false)} submitLabel="Pflicht aufheben" submitClassName="btn" confirm="MFA-Pflicht für alle aufheben?">
            {null}
          </ActionForm>
        ) : (
          <ActionForm
            action={setMfaRequiredAction.bind(null, true)}
            submitLabel="MFA für alle Pflicht machen"
            submitClassName="btn"
            confirm="MFA für alle zur Pflicht machen? Wer sie noch nicht hat, muss sie nach der nächsten Anmeldung einrichten."
          >
            {!selfHasMfa && <p className="muted">Dafür musst du zuerst deine eigene MFA einrichten (Einstellungen → Sicherheit).</p>}
          </ActionForm>
        )}
      </section>

      <section className="card flex max-w-xl flex-col gap-3" data-testid="operator-settings">
        <h2 className="font-semibold">Betreiber (Datenschutz und Nutzungsbedingungen)</h2>
        <p className="text-sm muted">
          Die Seiten{" "}
          <a href="/datenschutz" className="link" target="_blank" rel="noopener">
            /datenschutz
          </a>{" "}
          und{" "}
          <a href="/nutzungsbedingungen" className="link" target="_blank" rel="noopener">
            /nutzungsbedingungen
          </a>{" "}
          sind ohne Anmeldung erreichbar und nennen diese Angaben. <strong>Sie sind damit öffentlich sichtbar.</strong> Ohne Angaben
          steht dort nur „die Person, die diese Instanz betreibt“. Die Texte beschreiben, was die App tut; ob sie für deine Instanz
          rechtlich ausreichen, prüfst du selbst.
        </p>
        <ActionForm action={setOperatorAction} submitLabel="Speichern" submitClassName="btn" resetOnSuccess={false}>
          <div>
            <label className="label" htmlFor="operator-name">
              Name
            </label>
            <input id="operator-name" name="operatorName" defaultValue={operator.name} maxLength={OPERATOR_NAME_MAX} className="input" autoComplete="off" />
          </div>
          <div>
            <label className="label" htmlFor="operator-email">
              Kontaktadresse
            </label>
            <input id="operator-email" name="operatorEmail" type="email" defaultValue={operator.email} maxLength={254} className="input" autoComplete="off" />
          </div>
          <div>
            <label className="label" htmlFor="operator-address">
              Anschrift <span className="font-normal text-muted">(optional)</span>
            </label>
            <textarea id="operator-address" name="operatorAddress" defaultValue={operator.address} maxLength={OPERATOR_ADDRESS_MAX} rows={3} className="input" />
          </div>
        </ActionForm>
      </section>

      <section className="card flex max-w-xl flex-col gap-3" data-testid="connector-settings">
        <h2 className="font-semibold">Adresse des KI-Connectors</h2>
        <p className="text-sm muted">
          Öffentliche Adresse des OAuth-Gateways vor <code>/api/mcp</code> für claude.ai, Claude Desktop und die Handy-App. Nutzer sehen
          sie unter „Einstellungen → API-Keys“. Nur <code>https://</code>. Leer = Rückfall auf <code>MCP_CONNECTOR_URL</code>
          {envConnector ? (
            <>
              {" "}
              (zurzeit <code data-testid="connector-env">{envConnector}</code>)
            </>
          ) : (
            " (nicht gesetzt)"
          )}
          .
        </p>
        <ActionForm action={setConnectorUrlAction} submitLabel="Speichern" submitClassName="btn" resetOnSuccess={false}>
          <div>
            <label className="label" htmlFor="connector-url">
              Adresse
            </label>
            <input
              id="connector-url"
              name="connectorUrl"
              type="url"
              inputMode="url"
              defaultValue={storedConnector ?? ""}
              maxLength={CONNECTOR_URL_MAX}
              placeholder="https://connector.example.org/mcp"
              className="input"
            />
          </div>
        </ActionForm>
      </section>

      <section className="card flex max-w-xl flex-col gap-3" data-testid="calendar-settings">
        <h2 className="font-semibold">Google Kalender (direkt eintragen)</h2>
        <p className="text-sm muted">
          Termine aus Notizen kann jede Person ohne Einrichtung über einen vorausgefüllten Google-Link oder als .ics übernehmen. Zusätzlich lässt sich
          das direkte Eintragen in einen Zielkalender je Topic einschalten — dafür braucht das Google-Cloud-Projekt die Calendar API, die
          Kalender-Berechtigungen und die Weiterleitungs-URI{" "}
          {calendar.redirectUri ? <code className="break-all">{calendar.redirectUri}</code> : <code>&lt;PUBLIC_URL&gt;/api/kalender/google/callback</code>} (Anleitung:
          docs/betrieb/zugangsdaten.md, Abschnitt 9).
        </p>
        <p className="text-sm" data-testid="calendar-settings-status">
          {!calendar.credentials
            ? "Nicht möglich: AUTH_GOOGLE_ID und AUTH_GOOGLE_SECRET sind nicht gesetzt."
            : calendar.enabled
              ? "Eingeschaltet. Jede Person verbindet ihr Google-Konto unter Einstellungen → Kalender."
              : "Ausgeschaltet (Standard) — für Nutzer unsichtbar."}
        </p>
        {calendar.credentials &&
          (calendar.enabled ? (
            <ActionForm action={setCalendarEnabledAction.bind(null, false)} submitLabel="Ausschalten" submitClassName="btn">
              {null}
            </ActionForm>
          ) : (
            <ActionForm action={setCalendarEnabledAction.bind(null, true)} submitLabel="Einschalten" submitClassName="btn">
              {null}
            </ActionForm>
          ))}
      </section>

      <section className="card max-w-xl">
        <h2 className="mb-3 font-semibold">Nutzer einladen</h2>
        <ActionForm action={inviteUserAction} submitLabel="Einladen">
          <div>
            <label className="label" htmlFor="invite-email">
              E-Mail
            </label>
            <input id="invite-email" name="email" type="email" required className="input" autoComplete="off" autoCapitalize="none" />
          </div>
          <div>
            <label className="label" htmlFor="invite-name">
              Name <span className="font-normal text-muted">(optional)</span>
            </label>
            <input id="invite-name" name="name" maxLength={120} className="input" />
          </div>
          <div>
            <label className="label" htmlFor="invite-role">
              Rolle
            </label>
            <select id="invite-role" name="role" defaultValue="USER" className="input">
              <option value="USER">Nutzer</option>
              <option value="ADMIN">Admin</option>
            </select>
          </div>
        </ActionForm>
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="font-semibold">Nutzer</h2>
        <ul className="flex flex-col divide-y divide-line" data-testid="user-list">
          {users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-3 py-2" data-testid={`user-${u.email}`}>
              <div className="min-w-48 flex-1">
                <p className="text-sm font-medium">
                  {u.email} {u.id === actor.userId && <span className="text-xs text-muted">(du)</span>}
                </p>
                <p className="text-xs text-muted">
                  {u.name ? `${u.name} · ` : ""}
                  {USER_STATUS_LABEL[u.status]} · zuletzt angemeldet {formatDateTime(u.lastLoginAt)} ·{" "}
                  <span data-testid="user-mfa">{u.totpEnabledAt ? "MFA aktiv" : "ohne MFA"}</span>
                </p>
              </div>
              {u.id !== actor.userId && u.totpEnabledAt && (
                <ActionForm
                  action={resetUserMfaAction.bind(null, u.id)}
                  submitLabel="MFA zurücksetzen"
                  submitClassName="btn"
                  className="flex items-center gap-2"
                  confirm={`MFA von ${u.email} zurücksetzen? Alle Sitzungen enden sofort.`}
                >
                  {null}
                </ActionForm>
              )}
              <ActionForm action={setUserRoleAction.bind(null, u.id)} submitLabel="Ändern" submitClassName="btn" className="flex items-center gap-2" resetOnSuccess={false}>
                <select name="role" defaultValue={u.role} className="input w-auto" aria-label={`Rolle von ${u.email}`}>
                  {(["USER", "ADMIN"] as const).map((r) => (
                    <option key={r} value={r}>
                      {USER_ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
              </ActionForm>
              {u.id !== actor.userId &&
                (u.status === "BLOCKED" ? (
                  <ActionForm action={setUserBlockedAction.bind(null, u.id, false)} submitLabel="Entsperren" submitClassName="btn" className="flex items-center gap-2">
                    {null}
                  </ActionForm>
                ) : (
                  <ActionForm
                    action={setUserBlockedAction.bind(null, u.id, true)}
                    submitLabel="Sperren"
                    submitClassName="btn-danger"
                    className="flex items-center gap-2"
                    confirm={`${u.email} sperren? Alle Sitzungen enden sofort.`}
                  >
                    {null}
                  </ActionForm>
                ))}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
