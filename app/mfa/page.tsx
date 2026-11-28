import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ActionForm } from "@/components/action-form";
import { TotpCodeInput } from "@/components/mfa-setup";
import { safeInternalPath } from "@/lib/auth/redirect";
import { getSessionState, pathForGate } from "@/lib/auth/session";

import { verifyRecoveryCodeAction, verifyTotpAction } from "./actions";
import { MfaShell } from "./shell";

export const metadata: Metadata = { title: "Bestätigung" };

/** Zweiter Faktor nach der Anmeldung (halbe Sitzung). */
export default async function MfaVerifyPage({ searchParams }: { searchParams: Promise<{ ziel?: string | string[] }> }) {
  const { ziel } = await searchParams;
  // Ursprünglich aufgerufene Seite (nur interne Pfade), nach dem Code dorthin.
  const target = safeInternalPath(Array.isArray(ziel) ? ziel[0] : ziel);
  const state = await getSessionState();
  if (!state) redirect("/login");
  if (state.gate !== "verify") redirect(pathForGate(state.gate, target));

  return (
    <MfaShell title="Zweiter Faktor" email={state.email}>
      <section className="card flex flex-col gap-3">
        <p className="muted">Gib den aktuellen Code aus deiner Authenticator-App ein.</p>
        <ActionForm action={verifyTotpAction} submitLabel="Bestätigen">
          <input type="hidden" name="ziel" value={target} />
          <TotpCodeInput id="mfa-code" />
        </ActionForm>
      </section>

      <details className="card">
        <summary className="cursor-pointer text-sm font-medium">Kein Zugriff auf die App? Wiederherstellungscode verwenden</summary>
        <div className="mt-3">
          <ActionForm action={verifyRecoveryCodeAction} submitLabel="Mit Wiederherstellungscode anmelden" submitClassName="btn">
            <input type="hidden" name="ziel" value={target} />
            <div>
              <label className="label" htmlFor="recovery-code">
                Wiederherstellungscode
              </label>
              <input id="recovery-code" name="recoveryCode" required autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" className="input font-mono" placeholder="abcde-fghjk" />
            </div>
          </ActionForm>
        </div>
      </details>
    </MfaShell>
  );
}
