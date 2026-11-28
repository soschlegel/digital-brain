import type { Metadata } from "next";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { formatDateTime } from "@/components/labels";
import { RegenerateCodesForm, TotpCodeInput, TotpSetupPanel } from "@/components/mfa-setup";
import { getMfaOverview } from "@/lib/auth/mfa";
import { requirePageActor } from "@/lib/auth/session";

import { confirmSetupAction, disableMfaAction, regenerateCodesAction, startSetupAction } from "./actions";

export const metadata: Metadata = { title: "Sicherheit" };

export default async function SecurityPage() {
  const actor = await requirePageActor();
  const mfa = await getMfaOverview(actor.userId);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Sicherheit</h1>
          <HelpLink to="mfa" />
        </div>
        <p className="muted">
          Zweiter Faktor (MFA) mit einer Authenticator-App. Er wird nach jeder Anmeldung abgefragt; für API-Keys (MCP, Git) gilt er nicht.
        </p>
      </div>

      <section className="card flex flex-col gap-3">
        <h2 className="font-semibold">Zwei-Faktor-Anmeldung</h2>
        <p className="text-sm" data-testid="mfa-status">
          {mfa.enabled ? `Aktiv seit ${formatDateTime(mfa.enabledAt)}` : "Nicht eingerichtet"}
          {mfa.required && " · für alle Pflicht"}
        </p>
        {!mfa.enabled && (
          <TotpSetupPanel
            pending={mfa.pending}
            startAction={startSetupAction}
            confirmAction={confirmSetupAction}
            doneHref="/einstellungen/sicherheit"
            doneLabel="Fertig"
          />
        )}
      </section>

      {mfa.enabled && (
        <>
          <section className="card flex flex-col gap-3">
            <h2 className="font-semibold">Wiederherstellungscodes</h2>
            <p className="muted" data-testid="recovery-codes-left">
              Noch {mfa.recoveryCodesLeft} unbenutzte Codes. Neue Codes machen alle bisherigen ungültig.
            </p>
            <RegenerateCodesForm action={regenerateCodesAction} />
          </section>

          <section className="card flex flex-col gap-3">
            <h2 className="font-semibold">MFA abschalten</h2>
            {mfa.required ? (
              <p className="muted">MFA ist für alle Pflicht und kann nicht abgeschaltet werden.</p>
            ) : (
              <ActionForm action={disableMfaAction} submitLabel="MFA abschalten" submitClassName="btn-danger" confirm="MFA wirklich abschalten?">
                <TotpCodeInput id="disable-code" />
              </ActionForm>
            )}
          </section>
        </>
      )}
    </div>
  );
}
