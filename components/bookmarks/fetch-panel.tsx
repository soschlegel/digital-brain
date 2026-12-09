/**
 * Abruf der Zielseite auf der Detailseite eines Links: Zustand, Grund,
 * „Neu abrufen“ (ab Bearbeitungsrecht, nur bei eingeschaltetem Abruf) und
 * der abgerufene Text einklappbar.
 *
 * Der Seitentext ist FREMDER Inhalt: Er steht nur als Textknoten in einem
 * `<pre>` (React setzt nie HTML), Adressen daraus werden nicht verlinkt.
 */
import type { BookmarkFetchState } from "@/lib/generated/prisma/client";

import { refetchBookmarkAction } from "@/app/(app)/projekte/bookmark-actions";
import { ActionForm } from "@/components/action-form";
import { AutoRefresh } from "@/components/content/auto-refresh";
import { formatDateTime } from "@/components/labels";
import { bookmarkHost } from "@/lib/bookmarks/url";

/** Kurzform für die Liste. NEVER = kein Hinweis. */
export const FETCH_BADGE: Record<BookmarkFetchState, string | null> = {
  NEVER: null,
  PENDING: "wird abgerufen",
  FETCHED: "Seite abgerufen",
  FAILED: "Abruf fehlgeschlagen",
  BLOCKED: "Abruf blockiert",
  UNSUPPORTED: "Seite nicht auswertbar",
};

const EXCERPT_MAX = 5000;

type FetchFields = {
  id: string;
  url: string;
  fetchState: BookmarkFetchState;
  fetchedAt: Date | null;
  fetchError: string | null;
  finalUrl: string | null;
  contentType: string | null;
  contentTitle: string | null;
  contentDescription: string | null;
  contentText: string | null;
};

/** Dezenter Hinweis in der Liste. */
export function FetchBadge({ state }: { state: BookmarkFetchState }) {
  const label = FETCH_BADGE[state];
  if (!label) return null;
  const tone = state === "FAILED" || state === "BLOCKED" ? "text-danger" : "text-muted";
  return (
    <span className={`text-xs ${tone}`} data-testid="bookmark-fetch-badge" data-state={state}>
      {label}
    </span>
  );
}

function statusText(b: FetchFields): string {
  const at = b.fetchedAt ? formatDateTime(b.fetchedAt) : null;
  switch (b.fetchState) {
    case "NEVER":
      return "Noch nicht abgerufen.";
    case "PENDING":
      return "Wird abgerufen …";
    case "FETCHED":
      return `Abgerufen am ${at}.`;
    case "FAILED":
      return `Abruf fehlgeschlagen${at ? ` (${at})` : ""}.`;
    case "BLOCKED":
      return `Nicht abgerufen — Adresse nicht erlaubt${at ? ` (${at})` : ""}.`;
    case "UNSUPPORTED":
      return `Abgerufen, aber nicht auswertbar${at ? ` (${at})` : ""}.`;
  }
}

export function BookmarkFetchPanel({ bookmark: b, enabled, canEdit }: { bookmark: FetchFields; enabled: boolean; canEdit: boolean }) {
  // Ausgeschaltet und nie abgerufen: nichts anzeigen (wie vor der Funktion).
  if (!enabled && b.fetchState === "NEVER") return null;
  const text = b.contentText ?? "";
  const excerpt = text.length > EXCERPT_MAX ? `${text.slice(0, EXCERPT_MAX)} …` : text;
  const redirected = b.finalUrl && b.finalUrl !== b.url.replace(/#.*$/, "") ? b.finalUrl : null;
  return (
    <section className="card flex min-w-0 flex-col gap-2" data-testid="bookmark-fetch" data-state={b.fetchState}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Zielseite</h3>
        {enabled && canEdit && b.fetchState !== "PENDING" && (
          <ActionForm action={refetchBookmarkAction.bind(null, b.id)} submitLabel={b.fetchState === "NEVER" ? "Jetzt abrufen" : "Neu abrufen"} submitClassName="btn" className="inline-flex">
            {null}
          </ActionForm>
        )}
      </div>
      <p className="text-sm" data-testid="bookmark-fetch-status">
        {statusText(b)}
      </p>
      {b.fetchError && (
        <p className="break-words text-sm text-muted" data-testid="bookmark-fetch-reason">
          {b.fetchError}
        </p>
      )}
      {!enabled && <p className="text-xs text-muted">Der Abruf ist in dieser Installation ausgeschaltet; der gespeicherte Stand bleibt.</p>}
      {redirected && (
        <p className="break-all text-xs text-muted" data-testid="bookmark-fetch-final">
          Weitergeleitet nach {bookmarkHost(redirected)}: {redirected}
        </p>
      )}
      {b.fetchState === "FETCHED" && (b.contentTitle || b.contentDescription) && (
        <dl className="grid min-w-0 gap-1 text-sm">
          {b.contentTitle && (
            <div className="min-w-0">
              <dt className="inline text-muted">Titel der Seite: </dt>
              <dd className="inline break-words" data-testid="bookmark-fetch-title">
                {b.contentTitle}
              </dd>
            </div>
          )}
          {b.contentDescription && (
            <div className="min-w-0">
              <dt className="inline text-muted">Beschreibung der Seite: </dt>
              <dd className="inline break-words">{b.contentDescription}</dd>
            </div>
          )}
        </dl>
      )}
      {text && (
        <details className="min-w-0" data-testid="bookmark-fetch-details">
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm sm:min-h-0">
            Text der Seite ({text.length.toLocaleString("de-DE")} Zeichen{text.length > EXCERPT_MAX ? ", Auszug" : ""})
          </summary>
          <p className="mb-1 text-xs text-muted">Inhalt der fremden Seite, nur als Text angezeigt.</p>
          <pre className="max-h-96 max-w-full overflow-y-auto whitespace-pre-wrap break-words rounded border border-line p-2 font-sans text-sm" data-testid="bookmark-fetch-text">
            {excerpt}
          </pre>
        </details>
      )}
      <AutoRefresh active={b.fetchState === "PENDING"} />
    </section>
  );
}
