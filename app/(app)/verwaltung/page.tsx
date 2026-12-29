import type { Metadata } from "next";
import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { Guide } from "@/components/ui/guide";
import { FORM_WIDTH } from "@/components/ui/page-width";
import { SettingSwitch } from "@/components/ui/switch";
import { BookmarkFetchSettings } from "@/components/bookmarks/fetch-settings-section";
import { OcrSettings } from "@/components/insights/ocr-settings-section";
import { MailInboxSettings } from "@/components/mail/mail-settings-section";
import { BuildSection } from "@/components/release-notes/build-section";
import { PublicSharingSettings } from "@/components/shares/settings-section";
import { LocalTranscriptionSettings } from "@/components/transcription/admin-section";
import { isMfaRequired } from "@/lib/auth/mfa-settings";
import { CONNECTOR_URL_MAX, envConnectorUrl, storedConnectorUrl } from "@/lib/settings/connector";
import { getOperator, OPERATOR_ADDRESS_MAX, OPERATOR_NAME_MAX } from "@/lib/settings/operator";
import { requireAdminPage } from "@/lib/auth/session";
import { getUser } from "@/lib/users/service";
import { appVersion, buildInfo } from "@/lib/version";

import { googleCalendarAvailability } from "@/lib/calendar/google/config";

import { setCalendarEnabledAction, setConnectorUrlAction, setMfaRequiredAction, setOperatorAction } from "./actions";

export const metadata: Metadata = { title: "Administration" };

/**
 * Gliederung der Seite: Reihenfolge der Gruppen und ihrer Abschnitte, zugleich
 * die Sprungleiste. Die Anker sind Adressen (`/verwaltung#betreiber`,
 * `/verwaltung#oeffentliche-links` stehen in Einstellungsleiste und Hinweisen)
 * und bleiben deshalb, auch wenn ein Abschnitt umzieht.
 */
const GROUPS = {
  anmeldung: { title: "Anmeldung und Rechtliches", links: [["mfa", "MFA-Pflicht"], ["betreiber", "Betreiber"]] },
  dienste: { title: "Verbindungen", links: [["ki-connector", "KI-Connector"], ["google-kalender", "Google Kalender"], ["posteingang", "Posteingang"]] },
  inhalte: { title: "Inhalte auswerten", links: [["zielseiten", "Zielseiten von Links"], ["texterkennung", "Texterkennung"], ["transkription", "Transkription"]] },
  teilen: { title: "Teilen", links: [["oeffentliche-links", "Öffentliche Links"]] },
  installation: { title: "Installation", links: [["version", "Laufende Version"]] },
} as const;

/** Abstand beim Anspringen: Am Handy klebt oben die Kopfzeile. */
const CARD = "card flex scroll-mt-20 flex-col gap-3 sm:scroll-mt-6";

/** Gruppe mit Überschrift; Karten untereinander. */
function Group({ of, children }: { of: keyof typeof GROUPS; children: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2.5" aria-labelledby={`gruppe-${of}`} data-testid={`admin-group-${of}`}>
      <h2 id={`gruppe-${of}`} className="section-label">
        {GROUPS[of].title}
      </h2>
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  );
}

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
    <div className={`${FORM_WIDTH} flex flex-col gap-6`}>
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

      <nav aria-label="Auf dieser Seite" className="card flex flex-col gap-x-10 gap-y-3 text-sm sm:flex-row sm:flex-wrap" data-testid="admin-toc">
        {Object.values(GROUPS).map((g) => (
          <div key={g.title} className="flex flex-col gap-0.5">
            <p className="text-muted">{g.title}</p>
            <ul className="flex flex-wrap gap-x-4 sm:flex-col">
              {g.links.map(([id, label]) => (
                <li key={id}>
                  <a href={`#${id}`} className="link inline-flex items-center max-md:min-h-11">
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <Group of="anmeldung">
      <section id="mfa" className={CARD} data-testid="mfa-settings">
        <SettingSwitch
          heading
          id="schalter-mfa"
          label="Zwei-Faktor-Anmeldung (MFA) für alle Pflicht"
          hintTestId="mfa-required-status"
          hint={
            mfaRequired
              ? "MFA ist für alle Pflicht. Wer sie noch nicht hat, richtet sie bei der nächsten Anmeldung ein."
              : `MFA ist freiwillig.${selfHasMfa ? "" : " Vor dem Einschalten musst du zuerst deine eigene MFA einrichten (Einstellungen → Sicherheit)."}`
          }
          on={mfaRequired}
          action={setMfaRequiredAction.bind(null, !mfaRequired)}
          confirm={
            mfaRequired
              ? "MFA-Pflicht für alle aufheben?"
              : "MFA für alle zur Pflicht machen? Wer sie noch nicht hat, muss sie nach der nächsten Anmeldung einrichten."
          }
          testId="mfa-switch"
        />
      </section>

      <section id="betreiber" className={CARD} data-testid="operator-settings">
        <h3 className="font-semibold">Betreiber (Datenschutz und Nutzungsbedingungen)</h3>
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
          <div className="grid gap-3 sm:grid-cols-2">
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
          </div>
          <div>
            <label className="label" htmlFor="operator-address">
              Anschrift <span className="font-normal text-muted">(optional)</span>
            </label>
            <textarea id="operator-address" name="operatorAddress" defaultValue={operator.address} maxLength={OPERATOR_ADDRESS_MAX} rows={2} className="input" />
          </div>
        </ActionForm>
      </section>

      </Group>

      <Group of="dienste">
      <section id="ki-connector" className={CARD} data-testid="connector-settings">
        <h3 className="font-semibold">Adresse des KI-Connectors</h3>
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

      <section id="google-kalender" className={CARD} data-testid="calendar-settings">
        <SettingSwitch
          heading
          id="schalter-google-kalender"
          label="Google Kalender (direkt eintragen)"
          hintTestId="calendar-settings-status"
          hint={
            !calendar.credentials
              ? "Nicht möglich: AUTH_GOOGLE_ID und AUTH_GOOGLE_SECRET sind nicht gesetzt."
              : calendar.enabled
                ? "Eingeschaltet. Jede Person verbindet ihr Google-Konto unter Einstellungen → Kalender."
                : "Ausgeschaltet (Standard) — für Nutzer unsichtbar."
          }
          on={calendar.credentials && calendar.enabled}
          disabled={!calendar.credentials}
          action={setCalendarEnabledAction.bind(null, !calendar.enabled)}
          testId="calendar-switch"
        />
        <Guide title="Anleitung: Was muss in Google eingerichtet sein?">
          <p className="muted">
          Termine aus Notizen kann jede Person ohne Einrichtung über einen vorausgefüllten Google-Link oder als .ics übernehmen. Zusätzlich lässt sich
          das direkte Eintragen in einen Zielkalender je Topic einschalten — dafür braucht das Google-Cloud-Projekt die Calendar API, die
          Kalender-Berechtigungen und die Weiterleitungs-URI{" "}
          {calendar.redirectUri ? <code className="break-all">{calendar.redirectUri}</code> : <code>&lt;PUBLIC_URL&gt;/api/kalender/google/callback</code>} (Anleitung:
          docs/betrieb/zugangsdaten.md, Abschnitt 9).
        </p>
        </Guide>
      </section>

      <MailInboxSettings />
      </Group>

      <Group of="inhalte">
        <BookmarkFetchSettings />
        <OcrSettings />
        <LocalTranscriptionSettings />
      </Group>

      <Group of="teilen">
        <PublicSharingSettings />
      </Group>

      <Group of="installation">
        <BuildSection version={appVersion()} build={buildInfo()} className={CARD} />
      </Group>
    </div>
  );
}
