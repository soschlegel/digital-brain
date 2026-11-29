import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { configuredProviders, signIn } from "@/lib/auth/auth";
import { devLoginAllowed } from "@/lib/auth/dev-login";
import { afterLoginHref, safeInternalPath } from "@/lib/auth/redirect";
import { getSessionState, pathForGate } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Anmelden" };

const ERRORS: Record<string, string> = {
  AccessDenied: "Anmeldung nicht möglich: Diese E-Mail-Adresse ist nicht eingeladen oder gesperrt.",
  Verification: "Der Anmeldelink ist abgelaufen.",
  Configuration: "Die Anmeldung ist auf dem Server nicht richtig eingerichtet.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; callbackUrl?: string }> }) {
  const { error, callbackUrl } = await searchParams;
  // Ursprünglich aufgerufene Seite (von proxy.ts) — nur interne Pfade.
  const target = safeInternalPath(callbackUrl);
  // Angemeldet (auch halb, mit offener MFA): dorthin, wo die Sitzung hingehört.
  const state = await getSessionState();
  if (state) redirect(pathForGate(state.gate, target));
  const providers = configuredProviders();
  const devLogin = devLoginAllowed();

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-4">
      <div>
        <h1 className="text-2xl font-semibold">Digital Brain</h1>
        <p className="muted">Anmeldung nur für eingeladene Nutzer.</p>
      </div>

      {error && (
        <p role="alert" className="rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger">
          {ERRORS[error] ?? "Anmeldung fehlgeschlagen."}
        </p>
      )}

      <div className="card flex flex-col gap-3">
        {providers.map((p) => (
          <form
            key={p.id}
            action={async () => {
              "use server";
              // Über die Weiche: erst nach der Anmeldung steht fest, ob MFA folgt.
              await signIn(p.id, { redirectTo: afterLoginHref(target) });
            }}
          >
            <button className="btn w-full" type="submit">
              Mit {p.name} anmelden
            </button>
          </form>
        ))}
        {providers.length === 0 && !devLogin && <p className="muted">Es ist kein Anmeldeanbieter eingerichtet.</p>}

        {devLogin && (
          <form action="/api/dev-login" method="post" className="flex flex-col gap-2 border-t border-line pt-3 first:border-t-0 first:pt-0">
            <label className="label" htmlFor="dev-email">
              Dev-Login (nur lokal)
            </label>
            <input id="dev-email" name="email" type="email" required className="input" placeholder="E-Mail" autoComplete="email" autoCapitalize="none" enterKeyHint="go" />
            <input type="hidden" name="callbackUrl" value={target} />
            <button className="btn-primary" type="submit">
              Anmelden
            </button>
          </form>
        )}
      </div>

      <nav className="flex flex-wrap gap-4 text-xs text-muted" aria-label="Rechtliches">
        <Link href="/datenschutz" className="link">
          Datenschutz
        </Link>
        <Link href="/nutzungsbedingungen" className="link">
          Nutzungsbedingungen
        </Link>
      </nav>
    </main>
  );
}
