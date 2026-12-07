import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { formatDateTime } from "@/components/labels";
import { MailAccountForm } from "@/components/mail/mail-account-form";
import { MailFolderChoices } from "@/components/mail/mail-folder-choices";
import { Guide } from "@/components/ui/guide";
import { errorMessage } from "@/lib/action";
import { requirePageActor } from "@/lib/auth/session";
import { listMailAccounts, listMailFolders, MAIL_ACCOUNTS_MAX, type MailAccountView } from "@/lib/mail/account";
import { findFolder, folderLabel, isSubfolder, MAIL_FOLDERS_MAX, type ServerFolder } from "@/lib/mail/folders";
import { isMailInboxEnabled } from "@/lib/mail/settings";

import { checkMailAccountAction, removeMailAccountAction, saveMailAccountAction, saveMailFoldersAction } from "./actions";

export const metadata: Metadata = { title: "Posteingang" };

function folderCount(n: number): string {
  return n === 1 ? "1 Ordner" : `${n} Ordner`;
}

/** Zustand der letzten Prüfung bzw. des letzten Abrufs, als kurze Zeile. */
function stateText(a: MailAccountView): string {
  if (a.lastError) return `Fehler: ${a.lastError}`;
  if (a.lastCheckedAt) return `in Ordnung · ${formatDateTime(a.lastCheckedAt)}`;
  return "noch nicht geprüft";
}

/**
 * Einstellungen → Posteingang: die eigenen Postfächer (bis zu 5) als Liste,
 * je Postfach bearbeiten (Zugangsdaten, Ordner bzw. Gmail-Labels), prüfen,
 * entfernen; „+ Postfach“. `?postfach=<id>` öffnet eines, `?postfach=neu`
 * das Formular für ein neues. Ohne Schalter der Administration gibt es die
 * Seite nicht.
 */
export default async function MailSettingsPage({ searchParams }: { searchParams: Promise<{ postfach?: string }> }) {
  const actor = await requirePageActor();
  if (!(await isMailInboxEnabled())) notFound();
  const accounts = await listMailAccounts(actor);
  const sp = await searchParams;
  const selected = typeof sp.postfach === "string" ? (accounts.find((a) => a.id === sp.postfach) ?? null) : null;
  const canAdd = accounts.length < MAIL_ACCOUNTS_MAX;
  const showNew = canAdd && (accounts.length === 0 || sp.postfach === "neu");

  // Ordnerliste des geöffneten Postfachs live vom Server; Fehler stehen im Abschnitt.
  let serverFolders: ServerFolder[] | null = null;
  let folderError: string | null = null;
  if (selected) {
    try {
      serverFolders = await listMailFolders(actor, selected.id);
    } catch (err) {
      folderError = errorMessage(err);
      if (folderError === null) throw err;
    }
  }
  const selectable = serverFolders?.filter((f) => f.selectable) ?? [];
  const choices = selectable.map((f) => {
    const parts = f.delimiter ? f.path.split(f.delimiter) : [f.path];
    return {
      path: f.path,
      label: parts[parts.length - 1] || f.path,
      depth: parts.length - 1,
      hasChildren: selectable.some((g) => isSubfolder(g.path, f.path, f.delimiter)),
    };
  });
  const missing = selected && serverFolders ? selected.folders.filter((s) => !findFolder(serverFolders, s.path)?.selectable) : [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Posteingang</h1>
          <HelpLink to="posteingangVerbinden" />
        </div>
        <p className="muted">
          Verbinde bis zu {MAIL_ACCOUNTS_MAX} E-Mail-Postfächer, um Mails aus gewählten Ordnern bzw. Gmail-Labels als Notiz zu übernehmen. Die App
          liest nur — sie verschickt, löscht, verschiebt und markiert nichts in deinen Postfächern.
        </p>
      </div>

      {accounts.length > 0 && (
        <section className="card flex flex-col gap-3" data-testid="mail-accounts">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Deine Postfächer</h2>
            <div className="flex flex-wrap gap-2">
              <Link href="/posteingang" className="btn" data-testid="mail-open-inbox">
                Zum Posteingang
              </Link>
              {canAdd && (
                <Link href="/einstellungen/posteingang?postfach=neu" className="btn-primary" data-testid="mail-add-account">
                  + Postfach
                </Link>
              )}
            </div>
          </div>
          <ul className="flex flex-col divide-y divide-line">
            {accounts.map((a) => (
              <li key={a.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4" data-testid="mail-account-row">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium [overflow-wrap:anywhere]" data-testid="mail-account-label">
                    {a.label}
                  </p>
                  <p className="text-muted [overflow-wrap:anywhere]">
                    {a.username} · {a.host}:{a.port} · {a.folders.length ? folderCount(a.folders.length) : "noch kein Ordner gewählt"}
                  </p>
                  <p className={a.lastError ? "text-danger [overflow-wrap:anywhere]" : "text-muted"} data-testid="mail-account-state">
                    {stateText(a)}
                  </p>
                </div>
                <div className="flex flex-wrap items-start gap-2">
                  <Link href={`/einstellungen/posteingang?postfach=${a.id}`} className="btn" aria-label={`${a.label} bearbeiten`}>
                    Bearbeiten
                  </Link>
                  <ActionForm action={checkMailAccountAction.bind(null, a.id)} submitLabel="Prüfen" submitClassName="btn" className="flex flex-col gap-1">
                    {null}
                  </ActionForm>
                  <ActionForm
                    action={removeMailAccountAction.bind(null, a.id)}
                    submitLabel="Entfernen"
                    submitClassName="btn-danger"
                    className="flex flex-col gap-1"
                    confirm={`Postfach „${a.label}“ entfernen? Server, Benutzername und Passwort werden gelöscht. Übernommene Notizen und die anderen Postfächer bleiben.`}
                  >
                    {null}
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
          {!canAdd && <p className="text-xs text-muted">Mehr als {MAIL_ACCOUNTS_MAX} Postfächer gehen nicht.</p>}
        </section>
      )}

      {selected && (
        <section className="card flex flex-col gap-3" data-testid="mail-folders">
          <h2 className="font-semibold [overflow-wrap:anywhere]">Ordner und Labels · {selected.label}</h2>
          <p className="text-sm muted">
            Die App zeigt aus diesem Postfach nur Mails aus den hier gewählten Ordnern (höchstens {MAIL_FOLDERS_MAX}). Bei Gmail ist jedes Label ein
            Ordner; verschachtelte Labels stehen eingerückt. Liegt dieselbe Mail in mehreren gewählten Labels, erscheint sie einmal.
          </p>
          {missing.length > 0 && (
            <p role="alert" className="text-sm text-danger" data-testid="mail-folders-missing">
              Nicht mehr im Postfach: {missing.map((m) => folderLabel(m.path, m.delimiter)).join(", ")}
            </p>
          )}
          {folderError ? (
            <p role="alert" className="text-sm text-danger" data-testid="mail-folders-error">
              Ordner ließen sich nicht laden: {folderError}
            </p>
          ) : choices.length === 0 ? (
            <p className="text-sm">Das Postfach meldet keine Ordner.</p>
          ) : (
            <ActionForm key={selected.id} action={saveMailFoldersAction.bind(null, selected.id)} submitLabel="Ordner speichern" submitClassName="btn-primary" resetOnSuccess={false}>
              <MailFolderChoices folders={choices} selected={selected.folders} max={MAIL_FOLDERS_MAX} />
            </ActionForm>
          )}
        </section>
      )}

      {selected && (
        <section className="card flex flex-col gap-3" data-testid="mail-account-edit">
          <h2 className="font-semibold [overflow-wrap:anywhere]">Zugangsdaten · {selected.label}</h2>
          <MailAccountForm
            key={selected.id}
            action={saveMailAccountAction}
            account={{ id: selected.id, label: selected.label, host: selected.host, port: selected.port, username: selected.username }}
          />
        </section>
      )}

      {showNew && (
        <section className="card flex flex-col gap-3" data-testid="mail-account-new">
          <h2 className="font-semibold">{accounts.length === 0 ? "Postfach verbinden" : "Weiteres Postfach verbinden"}</h2>
          <MailAccountForm key="neu" action={saveMailAccountAction} account={null} />
        </section>
      )}

      <section className="card flex flex-col gap-2 text-sm" data-testid="mail-app-password-help">
        <h2 className="font-semibold">Anleitungen</h2>
        <Guide title="App-Passwort: was ist das?" testId="mail-guide-general">
          <p>
            Viele Anbieter lassen sich per IMAP nur mit einem <strong>App-Passwort</strong> verbinden (ein eigenes Passwort nur für diese App, jederzeit
            widerrufbar). Es entsteht in den Sicherheits-Einstellungen deines Mailkontos, meist erst, wenn dort die Zwei-Faktor-Anmeldung eingeschaltet
            ist. IMAP muss im Konto erlaubt sein.
          </p>
          <p>Den Servernamen (meist „imap.“ und die Domain des Anbieters) und den Port (meist 993) nennt die Hilfe deines Anbieters.</p>
          <p className="muted">
            Manche Anbieter lassen IMAP nur noch mit ihrer eigenen Anmeldung (OAuth) zu und nehmen gar kein Passwort mehr an — solche Postfächer lassen
            sich hier nicht verbinden. Die Angaben können sich beim Anbieter ändern; maßgeblich ist dessen Hilfe.
          </p>
        </Guide>
        <Guide title="Gmail" testId="mail-guide-gmail">
          <p>
            Server <code>imap.gmail.com</code>, Port <code>993</code>, Benutzername ist deine vollständige Adresse. Als Passwort ein App-Passwort: Das
            gibt es erst, wenn im Google-Konto die Bestätigung in zwei Schritten eingeschaltet ist.
          </p>
          <p>
            Labels erscheinen als Ordner — aber nur, wenn beim Label in den Gmail-Einstellungen („Labels“) „In IMAP anzeigen“ gesetzt ist. Verschachtelte
            Labels stehen als „Label/Unterlabel“ in der Ordnerliste.
          </p>
          <p>
            <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer" className="link" data-new-tab>
              App-Passwort bei Google anlegen
            </a> ·{" "}
            <a href="https://support.google.com/accounts/answer/185833" target="_blank" rel="noopener noreferrer" className="link" data-new-tab>
              Hilfe von Google dazu
            </a>
          </p>
        </Guide>
        <Guide title="GMX und Web.de" testId="mail-guide-gmx">
          <p>IMAP zuerst in den Einstellungen des Postfachs freischalten.</p>
          <p>
            <a href="https://hilfe.gmx.net/pop-imap/einschalten.html" target="_blank" rel="noopener noreferrer" className="link" data-new-tab>
              Anleitung von GMX
            </a> ·{" "}
            <a href="https://hilfe.web.de/pop-imap/einschalten.html" target="_blank" rel="noopener noreferrer" className="link" data-new-tab>
              Anleitung von Web.de
            </a>
          </p>
        </Guide>
        <Guide title="iCloud" testId="mail-guide-icloud">
          <p>Ein „app-spezifisches Passwort“ im Apple-Account anlegen.</p>
          <p>
            <a href="https://account.apple.com/" target="_blank" rel="noopener noreferrer" className="link" data-new-tab>
              Apple-Account öffnen
            </a> ·{" "}
            <a href="https://support.apple.com/de-de/102654" target="_blank" rel="noopener noreferrer" className="link" data-new-tab>
              Hilfe von Apple dazu
            </a>
          </p>
        </Guide>
        <Guide title="Outlook und andere" testId="mail-guide-other">
          <p>Ob und wie IMAP mit Passwort geht, steht in der Hilfe des Anbieters.</p>
          <p>
            <a href="https://account.microsoft.com/security" target="_blank" rel="noopener noreferrer" className="link" data-new-tab>
              Sicherheitseinstellungen des Microsoft-Kontos
            </a>
          </p>
        </Guide>
      </section>
    </div>
  );
}
