/**
 * Öffentliche Seite eines Teilen-Links: /s/<token> (ohne Anmeldung, in
 * PUBLIC_PATHS von proxy.ts). Zeigt GENAU den geteilten Inhalt im aktuellen
 * Stand — Notiz als Markdown (sicherer Renderer, interne Verweise als Text,
 * Bilder/Anhänge nur nach lib/shares/public.ts) bzw. gespeicherten Link mit
 * Titel, Adresse und Beschreibung. Keine Autoren, Orte, Versionen,
 * „Verwendet in“, Aufgaben-Zuweisungen oder abgerufener Seitentext.
 *
 * Kopfzeilen: `noindex`, kein Referrer (das Token steht in der Adresse),
 * `no-store` — next.config.mjs für /s/…, dazu die Meta-Angaben unten. CSP
 * wie überall (proxy.ts), ohne Ausnahme.
 */
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";

import { formatDateTime } from "@/components/labels";
import { serverCodeRenderer } from "@/components/content/code-block-server";
import { Markdown } from "@/components/content/markdown";
import { PublicShareFrame } from "@/components/shares/public-frame";
import { bookmarkHost } from "@/lib/bookmarks/url";
import { clientIpFromRequest } from "@/lib/client-ip";
import { referenceOrigins } from "@/lib/content/references";
import { publicFilesOf, recordPublicAccess, resolvePublicView } from "@/lib/shares/public";
import { publicUrlResolver } from "@/lib/shares/render";
import { SHARE_ACCESS_COOKIE } from "@/lib/shares/token";

export const dynamic = "force-dynamic";

// Fest, ohne Datenbank: Kopf und Titel sind für gültige und ungültige Links gleich.
export const metadata: Metadata = {
  title: "Geteilter Inhalt",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ hinweis?: string | string[] }> };

function PasswordPage({ token, hint }: { token: string; hint?: string }) {
  return (
    <PublicShareFrame>
      <h1 className="text-2xl font-semibold">Passwort nötig</h1>
      <p className="muted">Dieser geteilte Inhalt ist mit einem Passwort geschützt.</p>
      <form method="post" action={`/s/${token}/zugang`} className="flex max-w-sm flex-col gap-3" data-testid="share-password-form">
        <div>
          <label htmlFor="share-password" className="label">
            Passwort
          </label>
          <input id="share-password" name="password" type="password" required maxLength={200} autoComplete="current-password" className="input" />
        </div>
        {hint === "falsch" && (
          <p role="alert" className="text-sm text-danger" data-testid="share-password-error">
            Das Passwort stimmt nicht.
          </p>
        )}
        {hint === "warten" && (
          <p role="alert" className="text-sm text-danger" data-testid="share-password-error">
            Zu viele Versuche. Bitte in einigen Minuten erneut versuchen.
          </p>
        )}
        <div>
          <button type="submit" className="btn-primary">
            Öffnen
          </button>
        </div>
      </form>
    </PublicShareFrame>
  );
}

export default async function PublicSharePage({ params, searchParams }: Props) {
  const [{ token }, query, cookieStore, headerList] = await Promise.all([params, searchParams, cookies(), headers()]);
  const view = await resolvePublicView(token, cookieStore.get(SHARE_ACCESS_COOKIE)?.value, clientIpFromRequest({ headers: headerList }));
  if (view.state === "missing") notFound();
  if (view.state === "password") {
    // Nur diese beiden festen Werte, nie freier Text aus der Adresse.
    const hint = query.hinweis === "falsch" || query.hinweis === "warten" ? query.hinweis : undefined;
    return <PasswordPage token={token} hint={hint} />;
  }
  await recordPublicAccess(view.share.id);

  if (view.state === "bookmark") {
    const b = view.bookmark;
    return (
      <PublicShareFrame>
        <p className="text-xs uppercase tracking-wide text-muted">Geteilter Link</p>
        <h1 className="break-words text-2xl font-semibold" data-testid="public-share-title">
          {b.title}
        </h1>
        <div className="card flex min-w-0 flex-col gap-2">
          <p className="flex min-w-0 flex-wrap items-center gap-x-2">
            <a href={b.url} target="_blank" rel="noopener noreferrer nofollow" className="btn-primary max-w-full" data-testid="public-share-url-open">
              Öffnen ↗
            </a>
            <span className="text-sm text-muted">{bookmarkHost(b.url)}</span>
          </p>
          <p className="break-all font-mono text-xs text-muted" data-testid="public-share-url">
            {b.url}
          </p>
          {b.description ? (
            <p className="whitespace-pre-line break-words text-sm" data-testid="public-share-description">
              {b.description}
            </p>
          ) : null}
        </div>
      </PublicShareFrame>
    );
  }

  const note = view.note;
  const files = await publicFilesOf(note);
  const resolveUrl = publicUrlResolver({ token, files: new Map([...files].map(([id, f]) => [id, f.kind])), origins: referenceOrigins() });
  return (
    <PublicShareFrame>
      <div className="flex flex-col gap-1">
        <p className="text-xs uppercase tracking-wide text-muted">Geteilte Notiz</p>
        <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]" data-testid="public-share-title">
          {note.title}
        </h1>
        <p className="text-xs text-muted">Stand: {formatDateTime(note.updatedAt)}</p>
      </div>
      <div className="card" data-testid="public-share-content">
        {note.content.trim() ? (
          <Markdown diagrams headingIds renderCode={serverCodeRenderer} resolveUrl={resolveUrl}>
            {note.content}
          </Markdown>
        ) : (
          <p className="muted">Leere Notiz.</p>
        )}
      </div>
    </PublicShareFrame>
  );
}
