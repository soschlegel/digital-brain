import type { Metadata } from "next";
import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { Guide } from "@/components/ui/guide";
import { BookmarkFetchSettings } from "@/components/bookmarks/fetch-settings-section";
import { OcrSettings } from "@/components/insights/ocr-settings-section";
import { MailInboxSettings } from "@/components/mail/mail-settings-section";
import { PublicSharingSettings } from "@/components/shares/settings-section";
import { LocalTranscriptionSettings } from "@/components/transcription/admin-section";
import { isMfaRequired } from "@/lib/auth/mfa-settings";
import { CONNECTOR_URL_MAX, envConnectorUrl, storedConnectorUrl } from "@/lib/settings/connector";
import { getOperator, OPERATOR_ADDRESS_MAX, OPERATOR_NAME_MAX } from "@/lib/settings/operator";
import { requireAdminPage } from "@/lib/auth/session";
import { getUser } from "@/lib/users/service";

import { googleCalendarAvailability } from "@/lib/calendar/google/config";

import { setCalendarEnabledAction, setConnectorUrlAction, setMfaRequiredAction, setOperatorAction } from "./actions";

export const metadata: Metadata = { title: "Administration" };

/** Administration: Einstellungen der ganzen Instanz. Nutzer stehen unter /verwaltung/benutzer. */
export default async function AdminPage() {
  const actor = await requireAdminPage();
  const [self, mfaRequired, storedConnector, calendar, operator] = await Promise.all([
    getUser(actor, actor.userId),
    isMfaRequired(),
    storedConnectorUrl(),
    googleCalendarAvailability(),
    getOperator(),
  ]);
  const envConnector = envConnectorUrl();
  const selfHasMfa = Boolean(self.totpEnabledAt);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Administration</h1>
          <HelpLink to="verwaltung" />
        </div>
        <p className="muted">
          Einstellungen für die ganze Installation. Nutzer einladen, sperren und ihre Rechte in Projekten vergeben: Reiter{" "}
          <Link href="/verwaltung/benutzer" className="link">
            Benutzerverwaltung
          </Link>
          .
        </p>
      </div>

      <div className="card-columns">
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

      <section id="betreiber" className="card flex max-w-xl scroll-mt-6 flex-col gap-3" data-testid="operator-settings">
        <h2 className="font-semibold">Betreiber (Datenschutz und Nutzungsbedingungen)</h2>
        {/* Der Hinweis auf die Öffentlichkeit bleibt immer sichtbar — er gehört nicht hinter einen Klick. */}
        <p className="text-sm">
          <strong>Diese Angaben sind öffentlich sichtbar</strong>, auch ohne Anmeldung.
        </p>
        <Guide title="Erläuterung: Wo erscheinen diese Angaben?">
          <p className="muted">
          Die Seiten{" "}
          {/* Kein target="_blank": In der installierten App öffnete das ein zweites Fenster. */}
          <a href="/datenschutz" className="link">
            /datenschutz
          </a>{" "}
          und{" "}
          <a href="/nutzungsbedingungen" className="link">
            /nutzungsbedingungen
          </a>{" "}
          sind ohne Anmeldung erreichbar und nennen diese Angaben. <strong>Sie sind damit öffentlich sichtbar.</strong> Ohne Angaben
          steht dort nur „die Person, die diese Instanz betreibt“. Die Texte beschreiben, was die App tut; ob sie für deine Instanz
          rechtlich ausreichen, prüfst du selbst.
        </p>
        </Guide>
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
        <Guide title="Erläuterung: Wofür ist die Adresse?">
          <p className="muted">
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
        </Guide>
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
        <Guide title="Anleitung: Was muss in Google eingerichtet sein?">
          <p className="muted">
          Termine aus Notizen kann jede Person ohne Einrichtung über einen vorausgefüllten Google-Link oder als .ics übernehmen. Zusätzlich lässt sich
          das direkte Eintragen in einen Zielkalender je Topic einschalten — dafür braucht das Google-Cloud-Projekt die Calendar API, die
          Kalender-Berechtigungen und die Weiterleitungs-URI{" "}
          {calendar.redirectUri ? <code className="break-all">{calendar.redirectUri}</code> : <code>&lt;PUBLIC_URL&gt;/api/kalender/google/callback</code>} (Anleitung:
          docs/betrieb/zugangsdaten.md, Abschnitt 9).
        </p>
        </Guide>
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

      <BookmarkFetchSettings />

      <OcrSettings />

      <LocalTranscriptionSettings />

      <MailInboxSettings />

      <PublicSharingSettings />
      </div>
    </div>
  );
}
