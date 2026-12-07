import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { HelpLink } from "@/components/HelpLink";
import { requirePageActor } from "@/lib/auth/session";
import { errorMessage } from "@/lib/action";
import { getMailAccount } from "@/lib/mail/account";
import { listInbox, type InboxPage } from "@/lib/mail/inbox";
import { isMailInboxEnabled } from "@/lib/mail/settings";
import { formatBytes, formatMailDate } from "@/lib/mail/text";

import { refreshInboxAction } from "./actions";

export const metadata: Metadata = { title: "Posteingang" };

function pageHref(page: number, folder: string | null): string {
  const q = new URLSearchParams({ seite: String(page) });
  if (folder) q.set("ordner", folder);
  return `/posteingang?${q}`;
}

/**
 * Posteingang: die Mails des einen Ordners, neueste zuerst, seitenweise.
 * Geladen live über IMAP (kurz zwischengespeichert, lib/mail/inbox.ts).
 * Alles aus der Mail erscheint nur als Text.
 */
export default async function InboxPageView({ searchParams }: { searchParams: Promise<{ seite?: string; ordner?: string }> }) {
  const actor = await requirePageActor();
  if (!(await isMailInboxEnabled())) notFound();
  const account = await getMailAccount(actor);

  const head = (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Posteingang</h1>
        <HelpLink to="posteingang" />
      </div>
      <p className="muted">
        Mails aus den gewählten Ordnern bzw. Labels deines Postfachs, die du als Notiz übernehmen kannst. Die App liest nur; übernommen wird erst,
        was du auswählst.
      </p>
    </div>
  );

  if (!account || account.folders.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        {head}
        <p className="card text-sm" data-testid="mail-not-connected">
          {account ? "Es ist noch kein Ordner gewählt." : "Es ist noch kein Postfach verbunden."}{" "}
          <Link href="/einstellungen/posteingang" className="link">
            {account ? "Ordner unter Einstellungen → Posteingang wählen" : "Postfach unter Einstellungen → Posteingang verbinden"}
          </Link>
          .
        </p>
      </div>
    );
  }

  const sp = await searchParams;
  const pageNo = Math.max(1, Number.parseInt(sp.seite ?? "1", 10) || 1);
  const folderFilter = typeof sp.ordner === "string" && sp.ordner.length <= 500 ? sp.ordner : null;
  let inbox: InboxPage | null = null;
  let error: string | null = null;
  try {
    inbox = await listInbox(actor, { page: pageNo, folder: folderFilter });
  } catch (err) {
    error = errorMessage(err);
    if (error === null) throw err;
  }

  return (
    <div className="flex flex-col gap-6">
      {head}
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm">
          {inbox ? (
            <>
              {inbox.total === 1 ? "1 Mail" : `${inbox.total} Mails`} · Stand{" "}
              {inbox.fetchedAt.toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" })}
            </>
          ) : null}
        </span>
        <form action={refreshInboxAction}>
          <button type="submit" className="btn" data-testid="mail-refresh">
            Aktualisieren
          </button>
        </form>
        <Link href="/einstellungen/posteingang" className="link text-sm">
          Verbindung
        </Link>
      </div>

      {error && (
        <p role="alert" className="card text-sm text-danger" data-testid="mail-error">
          {error}{" "}
          <Link href="/einstellungen/posteingang" className="link">
            Verbindung prüfen
          </Link>
        </p>
      )}

      {inbox && inbox.folders.length > 1 && (
        <form method="get" className="flex flex-wrap items-center gap-2" data-testid="mail-folder-filter">
          <label htmlFor="mail-filter" className="text-sm">
            Ordner
          </label>
          <select id="mail-filter" name="ordner" defaultValue={inbox.filter ?? ""} className="input w-auto max-w-full">
            <option value="">Alle ({inbox.folders.length})</option>
            {inbox.folders.map((f) => (
              <option key={f.path} value={f.path}>
                {f.label} ({f.total})
              </option>
            ))}
          </select>
          <button type="submit" className="btn">
            Filtern
          </button>
        </form>
      )}

      {inbox && (inbox.missing.length > 0 || inbox.capped > 0 || inbox.truncated) && (
        <p className="text-xs text-muted" data-testid="mail-list-notes">
          {inbox.missing.length > 0 && <>Nicht mehr im Postfach: {inbox.missing.join(", ")}. </>}
          {inbox.capped > 0 && <>{inbox.capped} weitere Unterordner wurden wegen der Obergrenze nicht abgefragt. </>}
          {inbox.truncated && <>Es werden nur die neuesten Mails je Ordner gezeigt.</>}
        </p>
      )}

      {inbox && inbox.items.length === 0 && (
        <p className="card text-sm" data-testid="mail-empty">
          In den gewählten Ordnern liegen keine Mails. Verschiebe in deinem Mailprogramm eine Mail dorthin (bei Gmail: Label vergeben) und tippe auf
          „Aktualisieren“.
        </p>
      )}

      {inbox && inbox.items.length > 0 && (
        <ul className="card flex flex-col divide-y divide-line p-0" data-testid="mail-list">
          {inbox.items.map((m) => {
            const sender = m.from[0] ? m.from[0].name || m.from[0].address : "(unbekannt)";
            return (
              <li key={m.ref} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:gap-4" data-testid="mail-item">
                <Link href={`/posteingang/${m.ref}`} className="flex min-h-11 min-w-0 flex-1 flex-col justify-center hover:underline">
                  <span className="truncate font-medium" data-testid="mail-item-subject">
                    {m.subject || "(ohne Betreff)"}
                  </span>
                  <span className="truncate text-sm text-muted">{sender}</span>
                  <span className="truncate text-xs text-muted" data-testid="mail-item-folders">
                    {m.folderLabels.join(" · ")}
                  </span>
                </Link>
                <span className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-muted">
                  {m.hasAttachments && (
                    <span title="Mit Anhängen" aria-label="Mit Anhängen" data-testid="mail-item-attachments">
                      📎
                    </span>
                  )}
                  <span>{formatMailDate(m.date)}</span>
                  <span>{formatBytes(m.size)}</span>
                  {m.imported && (
                    <Link href={`/verweis/notiz/${encodeURIComponent(m.imported.noteId)}`} className="rounded bg-accent-50 px-1.5 py-0.5 text-accent-700 hover:underline" data-testid="mail-item-imported">
                      übernommen → Notiz
                    </Link>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {inbox && inbox.pageCount > 1 && (
        <nav aria-label="Seiten" className="flex items-center gap-3 text-sm">
          {inbox.page > 1 ? (
            <Link href={pageHref(inbox.page - 1, inbox.filter)} className="btn">
              ← Neuere
            </Link>
          ) : null}
          <span className="text-muted">
            Seite {inbox.page} von {inbox.pageCount}
          </span>
          {inbox.page < inbox.pageCount ? (
            <Link href={pageHref(inbox.page + 1, inbox.filter)} className="btn">
              Ältere →
            </Link>
          ) : null}
        </nav>
      )}
    </div>
  );
}
