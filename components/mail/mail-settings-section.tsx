/**
 * Abschnitt der Administration: „Posteingang (E-Mail per IMAP)“, Standard
 * aus. Die Aktion prüft selbst auf Admin (lib/mail/settings.ts).
 */
import { setMailInboxAction } from "@/app/(app)/verwaltung/mail-actions";
import { HelpLink } from "@/components/HelpLink";
import { Guide } from "@/components/ui/guide";
import { SettingSwitch } from "@/components/ui/switch";
import { isMailInboxEnabled } from "@/lib/mail/settings";

export async function MailInboxSettings() {
  const enabled = await isMailInboxEnabled();
  return (
    <section id="posteingang" className="card flex max-w-xl scroll-mt-20 flex-col gap-3 sm:scroll-mt-6" data-testid="mail-inbox-settings">
      <SettingSwitch
        heading
        id="schalter-posteingang"
        label="Posteingang (E-Mail per IMAP)"
        hintTestId="mail-inbox-settings-status"
        hint={enabled ? "Eingeschaltet." : "Ausgeschaltet (Standard) — für Nutzer unsichtbar."}
        help={<HelpLink to="posteingangAdmin" compact />}
        on={enabled}
        action={setMailInboxAction.bind(null, !enabled)}
        testId="mail-inbox-switch"
      />
      <Guide title="Erläuterung: Was bedeutet das Einschalten?">
        <p className="muted">
          Eingeschaltet kann jede Person unter „Einstellungen → Posteingang“ ihr eigenes Postfach verbinden (IMAP mit App-Passwort, nur lesend) und
          Mails aus gewählten Ordnern bzw. Gmail-Labels als Notiz übernehmen. Der Server verbindet sich dafür mit dem Mailserver, den die Person
          einträgt — nur über TLS, nur Ports 993/143 und nur zu öffentlichen Adressen. Passwörter liegen verschlüsselt in der Datenbank; Mails werden
          nur angezeigt, gespeichert wird erst, was jemand übernimmt. Admins sehen fremde Postfächer nicht. Die Datenschutzerklärung nennt das,
          solange es eingeschaltet ist.
        </p>
      </Guide>
    </section>
  );
}
