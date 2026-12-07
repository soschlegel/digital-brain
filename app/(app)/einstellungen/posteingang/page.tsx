import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { formatDateTime } from "@/components/labels";
import { MailAccountForm } from "@/components/mail/mail-account-form";
import { MailFolderChoices } from "@/components/mail/mail-folder-choices";
import { errorMessage } from "@/lib/action";
import { requirePageActor } from "@/lib/auth/session";
import { getMailAccount, listMailFolders } from "@/lib/mail/account";
import { findFolder, folderLabel, isSubfolder, MAIL_FOLDERS_MAX, type ServerFolder } from "@/lib/mail/folders";
import { isMailInboxEnabled } from "@/lib/mail/settings";

import { checkMailAccountAction, removeMailAccountAction, saveMailAccountAction, saveMailFoldersAction } from "./actions";

export const metadata: Metadata = { title: "Posteingang" };

/**
 * Einstellungen → Posteingang: eigenes IMAP-Postfach verbinden (nur lesend),
 * Ordner bzw. Gmail-Labels wählen, prüfen, entfernen. Ohne Schalter der
 * Administration gibt es die Seite nicht.
 */
export default async function MailSettingsPage() {
  const actor = await requirePageActor();
  if (!(await isMailInboxEnabled())) notFound();
  const account = await getMailAccount(actor);

  // Ordnerliste live vom Server (nur wenn verbunden); Fehler stehen im Abschnitt.
  let serverFolders: ServerFolder[] | null = null;
  let folderError: string | null = null;
  if (account) {
    try {
      serverFolders = await listMailFolders(actor);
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
  const missing = account && serverFolders ? account.folders.filter((s) => !findFolder(serverFolders, s.path)?.selectable) : [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Posteingang</h1>
          <HelpLink to="posteingangVerbinden" />
        </div>
        <p className="muted">
          Verbinde dein E-Mail-Postfach, um Mails aus gewählten Ordnern bzw. Gmail-Labels als Notiz zu übernehmen. Die App liest nur — sie
          verschickt, löscht, verschiebt und markiert nichts in deinem Postfach.
        </p>
      </div>

      {account && (
        <section className="card flex flex-col gap-3" data-testid="mail-connection">
          <h2 className="font-semibold">Verbunden</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted">Server</dt>
            <dd className="[overflow-wrap:anywhere]" data-testid="mail-connection-host">
              {account.host}:{account.port}
            </dd>
            <dt className="text-muted">Benutzer</dt>
            <dd className="[overflow-wrap:anywhere]">{account.username}</dd>
            <dt className="text-muted">Ordner</dt>
            <dd className="[overflow-wrap:anywhere]" data-testid="mail-connection-folders">
              {account.folders.length
                ? account.folders.map((f) => `${folderLabel(f.path, f.delimiter)}${f.subfolders ? " (mit Unterordnern)" : ""}`).join(", ")
                : "— noch keiner gewählt —"}
            </dd>
            <dt className="text-muted">Zuletzt geprüft</dt>
            <dd>{account.lastCheckedAt ? formatDateTime(account.lastCheckedAt) : "—"}</dd>
          </dl>
          {account.folders.length > 0 && (
            <p>
              <Link href="/posteingang" className="btn-primary" data-testid="mail-open-inbox">
                Zum Posteingang
              </Link>
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <ActionForm action={checkMailAccountAction} submitLabel="Verbindung prüfen" submitClassName="btn" className="flex flex-col gap-2">
              {null}
            </ActionForm>
            <ActionForm
              action={removeMailAccountAction}
              submitLabel="Verbindung entfernen"
              submitClassName="btn-danger"
              className="flex flex-col gap-2"
              confirm="Verbindung entfernen? Server, Benutzername und Passwort werden gelöscht. Übernommene Notizen bleiben."
            >
              {null}
            </ActionForm>
          </div>
        </section>
      )}

      {account && (
        <section className="card flex flex-col gap-3" data-testid="mail-folders">
          <h2 className="font-semibold">Ordner und Labels</h2>
          <p className="text-sm muted">
            Die App zeigt nur Mails aus den hier gewählten Ordnern (höchstens {MAIL_FOLDERS_MAX}). Bei Gmail ist jedes Label ein Ordner; verschachtelte
            Labels stehen eingerückt. Liegt dieselbe Mail in mehreren gewählten Labels, erscheint sie einmal.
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
            <ActionForm action={saveMailFoldersAction} submitLabel="Ordner speichern" submitClassName="btn-primary" resetOnSuccess={false}>
              <MailFolderChoices folders={choices} selected={account.folders} max={MAIL_FOLDERS_MAX} />
            </ActionForm>
          )}
        </section>
      )}

      <section className="card flex flex-col gap-3">
        <h2 className="font-semibold">{account ? "Verbindung ändern" : "Postfach verbinden"}</h2>
        <MailAccountForm action={saveMailAccountAction} account={account ? { host: account.host, port: account.port, username: account.username } : null} />
      </section>

      <section className="card flex flex-col gap-2 text-sm" data-testid="mail-app-password-help">
        <h2 className="font-semibold">App-Passwort</h2>
        <p>
          Viele Anbieter lassen sich per IMAP nur mit einem <strong>App-Passwort</strong> verbinden (ein eigenes Passwort nur für diese App, jederzeit
          widerrufbar). Es entsteht in den Sicherheits-Einstellungen deines Mailkontos, meist erst, wenn dort die Zwei-Faktor-Anmeldung eingeschaltet
          ist. IMAP muss im Konto erlaubt sein.
        </p>
        <ul className="list-disc pl-5">
          <li>
            Gmail: Ein App-Passwort gibt es erst, wenn im Google-Konto die Bestätigung in zwei Schritten eingeschaltet ist. Labels erscheinen als
            Ordner — aber nur, wenn beim Label in den Gmail-Einstellungen („Labels“) „In IMAP anzeigen“ gesetzt ist.
          </li>
          <li>GMX und Web.de: IMAP zuerst in den Einstellungen des Postfachs freischalten.</li>
          <li>iCloud: ein „app-spezifisches Passwort“ im Apple-Account anlegen.</li>
          <li>Outlook und andere: Ob und wie IMAP mit Passwort geht, steht in der Hilfe des Anbieters.</li>
        </ul>
        <p>Den Servernamen (meist „imap.“ und die Domain des Anbieters) und den Port (meist 993) nennt die Hilfe deines Anbieters.</p>
        <p className="muted">
          Manche Anbieter lassen IMAP nur noch mit ihrer eigenen Anmeldung (OAuth) zu und nehmen gar kein Passwort mehr an — solche Postfächer lassen
          sich hier nicht verbinden. Die Angaben oben können sich beim Anbieter ändern; maßgeblich ist dessen Hilfe.
        </p>
      </section>
    </div>
  );
}
