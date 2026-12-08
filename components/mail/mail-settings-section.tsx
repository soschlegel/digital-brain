/**
 * Abschnitt der Administration: „Posteingang (E-Mail per IMAP)“, Standard
 * aus. Die Aktion prüft selbst auf Admin (lib/mail/settings.ts).
 */
import { setMailInboxAction } from "@/app/(app)/verwaltung/mail-actions";
import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { isMailInboxEnabled } from "@/lib/mail/settings";

export async function MailInboxSettings() {
  const enabled = await isMailInboxEnabled();
  return (
    <section className="card flex max-w-xl flex-col gap-3" data-testid="mail-inbox-settings">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Posteingang (E-Mail per IMAP)</h2>
        <HelpLink to="posteingangAdmin" compact />
      </div>
      <p className="text-sm muted">
        Eingeschaltet kann jede Person unter „Einstellungen → Posteingang“ ihr eigenes Postfach verbinden (IMAP mit App-Passwort, nur lesend) und
        Mails aus gewählten Ordnern bzw. Gmail-Labels als Notiz übernehmen. Der Server verbindet sich dafür mit dem Mailserver, den die Person einträgt — nur über TLS, nur
        Ports 993/143 und nur zu öffentlichen Adressen. Passwörter liegen verschlüsselt in der Datenbank; Mails werden nur angezeigt, gespeichert
        wird erst, was jemand übernimmt. Admins sehen fremde Postfächer nicht. Die Datenschutzerklärung nennt das, solange es eingeschaltet ist.
      </p>
      <p className="text-sm" data-testid="mail-inbox-settings-status">
        {enabled ? "Eingeschaltet." : "Ausgeschaltet (Standard) — für Nutzer unsichtbar."}
      </p>
      {enabled ? (
        <ActionForm action={setMailInboxAction.bind(null, false)} submitLabel="Ausschalten" submitClassName="btn">
          {null}
        </ActionForm>
      ) : (
        <ActionForm action={setMailInboxAction.bind(null, true)} submitLabel="Einschalten" submitClassName="btn">
          {null}
        </ActionForm>
      )}
    </section>
  );
}
