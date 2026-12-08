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

import { serverCodeRenderer } from "@/components/content/code-block-server";
import { PublicShareFrame } from "@/components/shares/public-frame";
import { PublicBookmarkView, PublicNoteView } from "@/components/shares/public-view";
import { clientIpFromRequest } from "@/lib/client-ip";
import { referenceOrigins } from "@/lib/content/references";
import { publicFilesOf, recordPublicAccess, resolvePublicView } from "@/lib/shares/public";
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

  if (view.state === "bookmark") return <PublicBookmarkView bookmark={view.bookmark} />;
  const files = await publicFilesOf(view.note);
  return (
    <PublicNoteView
      token={token}
      note={view.note}
      files={new Map([...files].map(([id, f]) => [id, f.kind]))}
      origins={referenceOrigins()}
      renderCode={serverCodeRenderer}
    />
  );
}
