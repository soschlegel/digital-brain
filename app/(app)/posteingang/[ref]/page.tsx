import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";

import { HelpLink } from "@/components/HelpLink";
import { MailImportForm } from "@/components/mail/mail-import-form";
import { MailText } from "@/components/mail/mail-text";
import { listWritablePlaces } from "@/lib/access";
import { errorMessage } from "@/lib/action";
import { requirePageActor } from "@/lib/auth/session";
import { getMailAccount } from "@/lib/mail/account";
import { getInboxMessage, parseMailRef, type InboxMessage } from "@/lib/mail/inbox";
import { MAIL_MAX_BYTES } from "@/lib/mail/imap";
import { isMailInboxEnabled } from "@/lib/mail/settings";
import { defaultNoteTitle, formatAddress, formatBytes, formatMailDate, type MailAddress } from "@/lib/mail/text";
import { QUICK_NOTE_TARGET_COOKIE, targetValue } from "@/lib/overview/service";
import { loadWritableChoices } from "@/lib/places/choices";

import { importMailAction } from "../actions";

export const metadata: Metadata = { title: "Mail" };

function Addresses({ label, list, testId }: { label: string; list: MailAddress[]; testId?: string }) {
  if (list.length === 0) return null;
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="[overflow-wrap:anywhere]" data-testid={testId}>
        {list.map(formatAddress).join(", ")}
      </dd>
    </>
  );
}

/** Eine Mail: Kopfzeilen, Text (nie HTML), Anhänge mit Größe, „Übernehmen“. */
export default async function MailPage({ params }: { params: Promise<{ ref: string }> }) {
  const actor = await requirePageActor();
  if (!(await isMailInboxEnabled())) notFound();
  const { ref } = await params;
  const parsed = parseMailRef(ref);
  if (!parsed) notFound();
  // Nur ein eigenes Postfach — fremde oder unbekannte Ids sind „nicht gefunden“.
  if (!(await getMailAccount(actor, parsed.accountId).catch(() => null))) notFound();

  let mail: InboxMessage | null = null;
  let error: string | null = null;
  try {
    mail = await getInboxMessage(actor, ref);
  } catch (err) {
    error = errorMessage(err);
    if (error === null) throw err;
  }

  const back = (
    <Link href="/posteingang" className="link text-sm">
      ← Posteingang
    </Link>
  );
  if (!mail) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <p role="alert" className="card text-sm text-danger" data-testid="mail-error">
          {error}
        </p>
      </div>
    );
  }

  const [places, pickerPlaces] = await Promise.all([listWritablePlaces(actor), loadWritableChoices(actor, "colon")]);
  const targets = places.flatMap((p) => p.places.map((pl) => ({ value: targetValue(p.id, pl.topicId), label: pl.topicName ? `${p.name} › ${pl.topicName}` : p.name })));
  const remembered = (await cookies()).get(QUICK_NOTE_TARGET_COOKIE)?.value ?? "";
  const defaultTarget = targets.some((t) => t.value === remembered) ? remembered : (targets[0]?.value ?? "");

  const subject = mail.message ? mail.message.subject : mail.summary.subject;
  const date = mail.message ? mail.message.date : mail.summary.date;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {back}
        <HelpLink to="posteingangUebernehmen" />
      </div>
      <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]" data-testid="mail-subject">
        {subject || "(ohne Betreff)"}
      </h1>

      {mail.imported.length > 0 && (
        <p role="status" className="card text-sm" data-testid="mail-imported">
          Schon übernommen ({mail.imported[0].createdAt.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" })}):{" "}
          <Link href={`/verweis/notiz/${encodeURIComponent(mail.imported[0].noteId)}`} className="link">
            Notiz öffnen
          </Link>
          {mail.imported.length > 1 ? ` · insgesamt ${mail.imported.length}-mal übernommen` : ""}
        </p>
      )}

      <section className="card flex flex-col gap-3">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <Addresses label="Von" list={mail.message ? mail.message.from : mail.summary.from} testId="mail-from" />
          {mail.message && <Addresses label="An" list={mail.message.to} />}
          {mail.message && <Addresses label="Kopie" list={mail.message.cc} />}
          {mail.message && <Addresses label="Antwort an" list={mail.message.replyTo} />}
          <dt className="text-muted">Datum</dt>
          <dd>{formatMailDate(date) || "—"}</dd>
          <dt className="text-muted">Postfach</dt>
          <dd className="[overflow-wrap:anywhere]" data-testid="mail-account">
            {mail.accountLabel}
          </dd>
          <dt className="text-muted">Ordner</dt>
          <dd className="[overflow-wrap:anywhere]" data-testid="mail-folder">
            {mail.folderLabel}
          </dd>
          <dt className="text-muted">Größe</dt>
          <dd>{formatBytes(mail.size)}</dd>
        </dl>
      </section>

      {mail.tooLarge ? (
        <p className="card text-sm" data-testid="mail-too-large">
          Diese Mail ist größer als {Math.round(MAIL_MAX_BYTES / 1024 / 1024)} MB und wird deshalb weder angezeigt noch übernommen.
        </p>
      ) : (
        <>
          <section className="card flex flex-col gap-3">
            {mail.message.fromHtml && (
              <p className="text-xs text-muted" data-testid="mail-html-hint">
                Diese Mail ist als HTML geschrieben. Angezeigt wird nur ihr Text — Bilder und anderes werden nicht geladen.
              </p>
            )}
            {mail.message.text ? <MailText text={mail.message.text} /> : <p className="text-sm text-muted">Die Mail enthält keinen Text.</p>}
            {mail.message.textTruncated && <p className="text-xs text-muted">Der Text ist gekürzt.</p>}
          </section>

          {mail.message.attachments.length > 0 && (
            <section className="card flex flex-col gap-2" data-testid="mail-attachments">
              <h2 className="font-semibold">Anhänge</h2>
              <ul className="flex flex-col gap-1 text-sm">
                {mail.message.attachments.map((a) => (
                  <li key={a.index} className="[overflow-wrap:anywhere]" data-testid="mail-attachment">
                    📎 {a.name} <span className="text-muted">({formatBytes(a.size)}{a.inline ? ", im Text eingebettet" : ""})</span>
                  </li>
                ))}
              </ul>
              {mail.message.moreAttachments > 0 && <p className="text-xs text-muted">Dazu {mail.message.moreAttachments} weitere, die nicht übernommen werden können.</p>}
            </section>
          )}

          <section className="card flex flex-col gap-3">
            <h2 className="font-semibold">Als Notiz übernehmen</h2>
            {targets.length === 0 ? (
              <p className="text-sm muted">Du kannst noch nirgends Notizen anlegen — dafür brauchst du ein Projekt oder Topic mit Schreibrecht.</p>
            ) : (
              <MailImportForm
                action={importMailAction.bind(null, ref)}
                targets={targets}
                places={pickerPlaces}
                defaultTarget={defaultTarget}
                defaultTitle={defaultNoteTitle(subject, date)}
                attachments={mail.message.attachments.map((a) => ({ index: a.index, name: a.name, sizeLabel: formatBytes(a.size), inline: a.inline }))}
              />
            )}
          </section>
        </>
      )}
    </div>
  );
}
