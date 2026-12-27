import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { HelpLink } from "@/components/HelpLink";
import { AttachmentIcon } from "@/components/shell/icons";
import { Badge, badgeClass } from "@/components/ui/badge";
import { RowList } from "@/components/ui/rows";
import { requirePageActor } from "@/lib/auth/session";
import { errorMessage } from "@/lib/action";
import { listMailAccounts } from "@/lib/mail/account";
import { listInbox, type InboxPage } from "@/lib/mail/inbox";
import { isMailInboxEnabled } from "@/lib/mail/settings";
import { formatBytes, formatMailDate } from "@/lib/mail/text";

import { refreshInboxAction, setMailThreadsAction } from "./actions";

/** Absender eines Verlaufs gekürzt: die ersten drei, dann „+ n“. */
function sendersLabel(senders: string[]): string {
  if (senders.length <= 3) return senders.join(", ");
  return `${senders.slice(0, 3).join(", ")} + ${senders.length - 3}`;
}

export const metadata: Metadata = { title: "Posteingang" };

/**
 * Filter als EIN Wert `f`: `<postfach>` oder `<postfach>|<ordner>` — so
 * genügt ein Auswahlfeld (Gruppen je Postfach) und es geht ohne JavaScript.
 */
function filterValue(account: string | null, folder: string | null): string {
  if (!account) return "";
  return folder ? `${account}|${folder}` : account;
}

function parseFilter(raw: string | undefined): { account: string | null; folder: string | null } {
  if (typeof raw !== "string" || !raw || raw.length > 700) return { account: null, folder: null };
  const i = raw.indexOf("|");
  return i < 0 ? { account: raw, folder: null } : { account: raw.slice(0, i), folder: raw.slice(i + 1) || null };
}

function pageHref(page: number, f: string): string {
  const q = new URLSearchParams({ seite: String(page) });
  if (f) q.set("f", f);
  return `/posteingang?${q}`;
}

/**
 * Posteingang: die Mails aller eigenen Postfächer in EINER Liste, neueste
 * zuerst, seitenweise, je Mail mit Postfach und Ordnern; Filter nach Postfach
 * und Ordner. Geladen live über IMAP, je Postfach getrennt (ein nicht
 * erreichbares blockiert die anderen nicht, sein Fehler steht als Zeile da).
 * Alles aus der Mail erscheint nur als Text.
 */
export default async function InboxPageView({ searchParams }: { searchParams: Promise<{ seite?: string; f?: string }> }) {
  const actor = await requirePageActor();
  if (!(await isMailInboxEnabled())) notFound();
  const accounts = await listMailAccounts(actor);

  const head = (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Posteingang</h1>
        <HelpLink to="posteingang" />
      </div>
      <p className="muted">
        Mails aus den gewählten Ordnern bzw. Labels deiner Postfächer, die du als Notiz übernehmen kannst. Die App liest nur; übernommen wird erst,
        was du auswählst.
      </p>
    </div>
  );

  if (accounts.length === 0 || accounts.every((a) => a.folders.length === 0)) {
    return (
      <div className="flex flex-col gap-6">
        {head}
        <p className="card text-sm" data-testid="mail-not-connected">
          {accounts.length ? "Es ist noch kein Ordner gewählt." : "Es ist noch kein Postfach verbunden."}{" "}
          <Link href="/einstellungen/posteingang" className="link">
            {accounts.length ? "Ordner unter Einstellungen → Posteingang wählen" : "Postfach unter Einstellungen → Posteingang verbinden"}
          </Link>
          .
        </p>
      </div>
    );
  }

  const sp = await searchParams;
  const pageNo = Math.max(1, Number.parseInt(sp.seite ?? "1", 10) || 1);
  const filter = parseFilter(sp.f);
  let inbox: InboxPage | null = null;
  let error: string | null = null;
  try {
    inbox = await listInbox(actor, { page: pageNo, account: filter.account, folder: filter.folder });
  } catch (err) {
    error = errorMessage(err);
    if (error === null) throw err;
  }
  const f = inbox ? filterValue(inbox.filterAccount, inbox.filterFolder) : "";
  const fetched = inbox?.accounts.map((a) => a.fetchedAt).filter((d): d is Date => d !== null) ?? [];
  const oldest = fetched.length ? new Date(Math.min(...fetched.map((d) => d.getTime()))) : null;
  const multi = (inbox?.accounts.length ?? 0) > 1;

  return (
    <div className="flex flex-col gap-6">
      {head}
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm">
          {inbox ? (
            <>
              {inbox.total === inbox.mailCount
                ? inbox.total === 1
                  ? "1 Mail"
                  : `${inbox.total} Mails`
                : `${inbox.total === 1 ? "1 Eintrag" : `${inbox.total} Einträge`} (${inbox.mailCount} Mails)`}
              {oldest && <> · Stand {oldest.toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" })}</>}
            </>
          ) : null}
        </span>
        <form action={refreshInboxAction}>
          <button type="submit" className="btn" data-testid="mail-refresh">
            Aktualisieren
          </button>
        </form>
        {inbox && (
          <form action={setMailThreadsAction}>
            <input type="hidden" name="on" value={inbox.threads ? "0" : "1"} />
            <button type="submit" className="btn" aria-pressed={inbox.threads} data-testid="mail-threads-toggle">
              Verläufe zusammenfassen: {inbox.threads ? "an" : "aus"}
            </button>
          </form>
        )}
        <Link href="/einstellungen/posteingang" className="link text-sm">
          Postfächer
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

      {inbox && inbox.accounts.some((a) => a.error || a.noFolders) && (
        <ul className="flex flex-col gap-1 text-sm" data-testid="mail-account-errors">
          {inbox.accounts
            .filter((a) => a.error || a.noFolders)
            .map((a) => (
              <li key={a.id} role={a.error ? "alert" : undefined} className={a.error ? "text-danger [overflow-wrap:anywhere]" : "text-muted"} data-testid="mail-account-error">
                {a.label}: {a.error ?? "noch kein Ordner gewählt"}{" "}
                <Link href={`/einstellungen/posteingang?postfach=${a.id}`} className="link">
                  Postfach öffnen
                </Link>
              </li>
            ))}
        </ul>
      )}

      {inbox && (multi || inbox.accounts.some((a) => a.folders.length > 1)) && (
        <form method="get" className="flex flex-wrap items-center gap-2" data-testid="mail-folder-filter">
          <label htmlFor="mail-filter" className="text-sm">
            Filter
          </label>
          <select id="mail-filter" name="f" defaultValue={f} className="input w-auto max-w-full">
            <option value="">{multi ? "Alle Postfächer" : "Alle Ordner"}</option>
            {inbox.accounts
              .filter((a) => a.folders.length > 0)
              .map((a) => (
                <optgroup key={a.id} label={a.label}>
                  {multi && <option value={a.id}>{a.label} — alle Ordner</option>}
                  {a.folders.map((fo) => (
                    <option key={fo.path} value={`${a.id}|${fo.path}`}>
                      {multi ? `${a.label} › ` : ""}
                      {fo.label} ({fo.total})
                    </option>
                  ))}
                </optgroup>
              ))}
          </select>
          <button type="submit" className="btn">
            Filtern
          </button>
        </form>
      )}

      {inbox && inbox.accounts.some((a) => a.missing.length > 0 || a.capped > 0 || a.truncated) && (
        <p className="text-xs text-muted" data-testid="mail-list-notes">
          {inbox.accounts.map((a) => (
            <span key={a.id}>
              {a.missing.length > 0 && <>{a.label}: nicht mehr im Postfach: {a.missing.join(", ")}. </>}
              {a.capped > 0 && <>{a.label}: {a.capped} weitere Unterordner wegen der Obergrenze nicht abgefragt. </>}
            </span>
          ))}
          {inbox.accounts.some((a) => a.truncated) && <>Es werden nur die neuesten Mails je Ordner gezeigt.</>}
        </p>
      )}

      {inbox && inbox.items.length === 0 && (
        <p className="card text-sm" data-testid="mail-empty">
          In den gewählten Ordnern liegen keine Mails. Verschiebe in deinem Mailprogramm eine Mail dorthin (bei Gmail: Label vergeben) und tippe auf
          „Aktualisieren“.
        </p>
      )}

      {inbox && inbox.items.length > 0 && (
        <RowList testId="mail-list">
          {inbox.items.map((m) => {
            const sender = m.count > 1 ? sendersLabel(m.senders) : m.from[0] ? m.from[0].name || m.from[0].address : "(unbekannt)";
            return (
              <li key={m.ref} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:gap-4" data-testid="mail-item">
                <Link href={`/posteingang/${m.ref}`} className="flex min-h-11 min-w-0 flex-1 flex-col justify-center hover:underline">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium" data-testid="mail-item-subject">
                      {m.subject || "(ohne Betreff)"}
                    </span>
                    {m.count > 1 && (
                      <Badge size="sm" title={`Verlauf mit ${m.count} Mails`} data-testid="mail-item-count">
                        {m.count}
                        {m.omitted > 0 ? "+" : ""}
                      </Badge>
                    )}
                  </span>
                  <span className="truncate text-sm text-muted">{sender}</span>
                  <span className="truncate text-xs text-muted">
                    {multi && (
                      <Badge tone="outline" size="sm" className="mr-1" data-testid="mail-item-account">
                        {m.accountLabel}
                      </Badge>
                    )}
                    <span data-testid="mail-item-folders">{m.folderLabels.join(" · ")}</span>
                  </span>
                </Link>
                <span className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-muted">
                  {m.hasAttachments && (
                    <span role="img" title="Mit Anhängen" aria-label="Mit Anhängen" data-testid="mail-item-attachments">
                      <AttachmentIcon />
                    </span>
                  )}
                  <span>{formatMailDate(m.date)}</span>
                  <span>{formatBytes(m.size)}</span>
                  {m.imported && (
                    <Link
                      href={`/verweis/notiz/${encodeURIComponent(m.imported.noteId)}`}
                      className={badgeClass({ tone: "accent", size: "sm", link: true })}
                      data-testid={m.importState === "partial" ? "mail-item-partial" : "mail-item-imported"}
                    >
                      {m.importState === "partial" ? "teilweise übernommen (neue Mails)" : "übernommen → Notiz"}
                    </Link>
                  )}
                </span>
              </li>
            );
          })}
        </RowList>
      )}

      {inbox && inbox.pageCount > 1 && (
        <nav aria-label="Seiten" className="flex items-center gap-3 text-sm">
          {inbox.page > 1 ? (
            <Link href={pageHref(inbox.page - 1, f)} className="btn">
              ← Neuere
            </Link>
          ) : null}
          <span className="text-muted">
            Seite {inbox.page} von {inbox.pageCount}
          </span>
          {inbox.page < inbox.pageCount ? (
            <Link href={pageHref(inbox.page + 1, f)} className="btn">
              Ältere →
            </Link>
          ) : null}
        </nav>
      )}
    </div>
  );
}
