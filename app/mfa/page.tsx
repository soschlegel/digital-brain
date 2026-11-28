import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ActionForm } from "@/components/action-form";
import { TotpCodeInput } from "@/components/mfa-setup";
import { getSessionState, pathForGate } from "@/lib/auth/session";

import { verifyRecoveryCodeAction, verifyTotpAction } from "./actions";
import { MfaShell } from "./shell";

export const metadata: Metadata = { title: "Bestätigung" };

/** Zweiter Faktor nach der Anmeldung (halbe Sitzung). */
export default async function MfaVerifyPage() {
  const state = await getSessionState();
  if (!state) redirect("/login");
  if (state.gate !== "verify") redirect(pathForGate(state.gate));

  return (
    <MfaShell title="Zweiter Faktor" email={state.email}>
      <section className="card flex flex-col gap-3">
        <p className="muted">Gib den aktuellen Code aus deiner Authenticator-App ein.</p>
        <ActionForm action={verifyTotpAction} submitLabel="Bestätigen">
          <TotpCodeInput id="mfa-code" />
        </ActionForm>
      </section>

      <details className="card">
        <summary className="cursor-pointer text-sm font-medium">Kein Zugriff auf die App? Wiederherstellungscode verwenden</summary>
        <div className="mt-3">
          <ActionForm action={verifyRecoveryCodeAction} submitLabel="Mit Wiederherstellungscode anmelden" submitClassName="btn">
            <div>
              <label className="label" htmlFor="recovery-code">
                Wiederherstellungscode
              </label>
              <input id="recovery-code" name="recoveryCode" required autoComplete="off" className="input font-mono" placeholder="abcde-fghjk" />
            </div>
          </ActionForm>
        </div>
      </details>
    </MfaShell>
  );
}
