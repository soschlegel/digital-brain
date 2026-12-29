import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";

import { HelpLink } from "@/components/HelpLink";
import { MailImportForm } from "@/components/mail/mail-import-form";
import { MailBody } from "@/components/mail/mail-text";
import { AttachmentIcon } from "@/components/shell/icons";
import { Badge } from "@/components/ui/badge";
import { listWritablePlaces } from "@/lib/access";
import { errorMessage } from "@/lib/action";
import { requirePageActor } from "@/lib/auth/session";
import { appendIsPublic } from "@/lib/mail/import";
import { getMailAccount } from "@/lib/mail/account";
import { getInboxThread, type InboxThread, type ThreadMail } from "@/lib/mail/inbox";
import { MAIL_MAX_BYTES } from "@/lib/mail/imap";
import { isMailInboxEnabled } from "@/lib/mail/settings";
import { defaultNoteTitle, formatAddress, formatBytes, formatMailDate, type MailAddress } from "@/lib/mail/text";
import { parseThreadRef } from "@/lib/mail/thread";
import { QUICK_NOTE_TARGET_COOKIE, targetValue } from "@/lib/overview/service";
import { loadWritableChoices } from "@/lib/places/choices";
import { markPublicTargets } from "@/lib/places/picker";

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

const formatAt = (d: Date) => d.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
const MAX_MB = Math.round(MAIL_MAX_BYTES / 1024 / 1024);

/** Hinweis für eine Mail, deren Text nicht geladen ist (zu groß, Verlauf zu lang, verschwunden). */
function NotLoaded({ mail }: { mail: ThreadMail }) {
  if (mail.state === "tooLarge") {
    return (
      <p className="text-sm" data-testid="mail-too-large">
        Diese Mail ist größer als {MAX_MB} MB und wird deshalb weder angezeigt noch übernommen.
      </p>
    );
  }
  if (mail.state === "missing") return <p className="text-sm text-muted">Diese Mail liegt nicht mehr im Ordner.</p>;
  return (
    <p className="text-sm text-muted">
      Nicht geladen (langer Verlauf).{" "}
      <Link href={`/posteingang/${mail.ref}`} className="link">
        Einzeln öffnen
      </Link>
    </p>
  );
}

/**
 * Eine Mail oder ein ganzer Verlauf: die jüngste Mail oben vollständig,
 * darunter die älteren chronologisch (eingeklappt mit Absender und Datum,
 * aufklappbar). Zitierter Vortext ist eingeklappt. Anhänge aller Mails ohne
 * Dubletten, „Übernehmen“ für den ganzen Verlauf. Alles nur als Text.
 */
export default async function MailPage({ params, searchParams }: { params: Promise<{ ref: string }>; searchParams: Promise<{ alle?: string }> }) {
  const actor = await requirePageActor();
  if (!(await isMailInboxEnabled())) notFound();
  const { ref } = await params;
  const parsed = parseThreadRef(ref);
  if (!parsed) notFound();
  // Nur ein eigenes Postfach — fremde oder unbekannte Ids sind „nicht gefunden“.
  if (!(await getMailAccount(actor, parsed.accountId).catch(() => null))) notFound();
  const all = (await searchParams).alle === "1";

  let thread: InboxThread | null = null;
  let error: string | null = null;
  try {
    thread = await getInboxThread(actor, ref, { all });
  } catch (err) {
    error = errorMessage(err);
    if (error === null) throw err;
  }

  const back = (
    <Link href="/posteingang" className="link text-sm">
      ← Posteingang
    </Link>
  );
  if (!thread) {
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

  const mails = thread.mails;
  const isThread = mails.length > 1;
  const newest = mails[mails.length - 1];
  const older = mails.slice(0, -1);
  const notLoaded = mails.filter((m) => m.state === "notLoaded").length;
  const importable = mails.some((m) => m.state === "loaded");
  const present = mails.filter((m) => m.state !== "missing");
  const newMails = present.filter((m) => m.imported.length === 0).length;
  const dates = mails.map((m) => m.date).filter((d): d is Date => d !== null);
  const latestImport = thread.imports[0] ?? null;
  const appendTo = thread.importState === "partial" ? latestImport : null;
  const appendPublic = appendTo ? await appendIsPublic(actor, appendTo.noteId) : false;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {back}
        <HelpLink to="posteingangUebernehmen" />
      </div>
      <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]" data-testid="mail-subject">
        {thread.subject || "(ohne Betreff)"}
      </h1>

      {isThread && (
        <p className="text-sm text-muted [overflow-wrap:anywhere]" data-testid="mail-thread-summary">
          Verlauf mit {mails.length} Mails
          {dates.length > 1 && (
            <>
              {" "}
              · {formatMailDate(dates[0])} bis {formatMailDate(dates[dates.length - 1])}
            </>
          )}
          {thread.participants.length > 0 && <> · {thread.participants.map((p) => p.name || p.address).join(", ")}</>}
        </p>
      )}

      {latestImport && (
        <p role="status" className="card text-sm" data-testid="mail-imported">
          {thread.importState === "partial" ? `Teilweise übernommen (${newMails === 1 ? "1 neue Mail" : `${newMails} neue Mails`})` : "Schon übernommen"} ({formatAt(latestImport.createdAt)}):{" "}
          <Link href={`/verweis/notiz/${encodeURIComponent(latestImport.noteId)}`} className="link">
            Notiz öffnen
          </Link>
          {thread.imports.length > 1 ? ` · insgesamt ${thread.imports.length} Notizen` : ""}
        </p>
      )}

      <section className="card flex flex-col gap-3" data-testid="mail-newest">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <Addresses label="Von" list={newest.from} testId="mail-from" />
          {newest.message && <Addresses label="An" list={newest.message.to} />}
          {newest.message && <Addresses label="Kopie" list={newest.message.cc} />}
          {newest.message && <Addresses label="Antwort an" list={newest.message.replyTo} />}
          <dt className="text-muted">Datum</dt>
          <dd>{formatMailDate(newest.date) || "—"}</dd>
          <dt className="text-muted">Postfach</dt>
          <dd className="[overflow-wrap:anywhere]" data-testid="mail-account">
            {thread.accountLabel}
          </dd>
          <dt className="text-muted">Ordner</dt>
          <dd className="[overflow-wrap:anywhere]" data-testid="mail-folder">
            {[...new Set(mails.map((m) => m.folderLabel))].join(" · ")}
          </dd>
          <dt className="text-muted">Größe</dt>
          <dd>{formatBytes(mails.reduce((n, m) => n + m.size, 0))}</dd>
        </dl>
      </section>

      <section className="card flex flex-col gap-3">
        {newest.message ? (
          <>
            {newest.message.fromHtml && (
              <p className="text-xs text-muted" data-testid="mail-html-hint">
                Diese Mail ist als HTML geschrieben. Angezeigt wird nur ihr Text — Bilder und anderes werden nicht geladen.
              </p>
            )}
            <MailBody body={newest.body} quoted={newest.quoted} />
            {newest.message.textTruncated && <p className="text-xs text-muted">Der Text ist gekürzt.</p>}
          </>
        ) : (
          <NotLoaded mail={newest} />
        )}
      </section>

      {isThread && (
        <section className="card flex flex-col gap-2" data-testid="mail-thread">
          <h2 className="font-semibold">Verlauf</h2>
          <p className="text-xs text-muted">Ältere Mails, älteste zuerst. Zum Lesen aufklappen.</p>
          <ol className="flex flex-col divide-y divide-line">
            {older.map((m) => (
              <li key={m.ref} className="py-2" data-testid="mail-thread-item">
                <details>
                  <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-2 text-sm">
                    <span className="font-medium [overflow-wrap:anywhere]">{m.from[0] ? m.from[0].name || m.from[0].address : "(unbekannt)"}</span>
                    <span className="text-muted">{formatMailDate(m.date)}</span>
                    {m.imported.length > 0 && <Badge tone="accent" size="sm">übernommen</Badge>}
                    {m.message?.attachments.length ? <span role="img" title="Mit Anhängen" aria-label="Mit Anhängen"><AttachmentIcon /></span> : null}
                  </summary>
                  <div className="mt-2 flex flex-col gap-2">
                    {m.message && m.message.to.length > 0 && <p className="text-xs text-muted [overflow-wrap:anywhere]">An: {m.message.to.map(formatAddress).join(", ")}</p>}
                    {m.message ? <MailBody body={m.body} quoted={m.quoted} testId="mail-thread-text" /> : <NotLoaded mail={m} />}
                  </div>
                </details>
              </li>
            ))}
          </ol>
          {notLoaded > 0 && (
            <p className="text-sm" data-testid="mail-thread-more">
              {notLoaded === 1 ? "1 ältere Mail ist" : `${notLoaded} ältere Mails sind`} noch nicht geladen.{" "}
              <Link href={`/posteingang/${ref}?alle=1`} className="link">
                Alle Mails laden
              </Link>
            </p>
          )}
        </section>
      )}

      {(thread.attachments.length > 0 || thread.moreAttachments > 0) && (
        <section className="card flex flex-col gap-2" data-testid="mail-attachments">
          <h2 className="font-semibold">Anhänge{isThread ? " des Verlaufs" : ""}</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {thread.attachments.map((a) => (
              <li key={a.hash} className="[overflow-wrap:anywhere]" data-testid="mail-attachment">
                <AttachmentIcon className="mr-1 inline align-[-0.15em] text-muted" />
                {a.name}{" "}
                <span className="text-muted">
                  ({formatBytes(a.size)}
                  {a.inline ? ", im Text eingebettet" : a.signature ? ", vermutlich Signatur oder Logo" : ""}
                  {a.occurrences > 1 ? `, in ${a.occurrences} Mails — nur einmal übernommen` : ""})
                </span>
              </li>
            ))}
          </ul>
          {thread.moreAttachments > 0 && <p className="text-xs text-muted">Dazu {thread.moreAttachments} weitere, die nicht übernommen werden können.</p>}
          {notLoaded > 0 && <p className="text-xs text-muted">Anhänge nicht geladener Mails fehlen hier.</p>}
        </section>
      )}

      {importable && (
        <section className="card flex flex-col gap-3">
          <h2 className="font-semibold">{isThread ? "Verlauf als Notiz übernehmen" : "Als Notiz übernehmen"}</h2>
          {isThread && notLoaded > 0 && (
            <p className="text-xs text-muted">Beim Übernehmen werden alle Mails des Verlaufs geholt (zusammen höchstens 50 MB); was nicht passt, wird in der Notiz genannt.</p>
          )}
          {targets.length === 0 ? (
            <p className="text-sm muted">Du kannst noch nirgends Notizen anlegen — dafür brauchst du ein Projekt oder Topic mit Schreibrecht.</p>
          ) : (
            <MailImportForm
              action={importMailAction.bind(null, ref)}
              targets={markPublicTargets(targets, pickerPlaces)}
              places={pickerPlaces}
              defaultTarget={defaultTarget}
              defaultTitle={defaultNoteTitle(thread.subject, newest.date)}
              attachments={thread.attachments.map((a) => ({ key: a.hash, name: a.name, sizeLabel: formatBytes(a.size), inline: a.inline, signature: a.signature, occurrences: a.occurrences }))}
              mailCount={mails.length}
              appendNote={appendTo ? { noteId: appendTo.noteId, at: appendTo.createdAt.toISOString(), newMails, publicTopic: appendPublic } : null}
            />
          )}
        </section>
      )}
    </div>
  );
}
