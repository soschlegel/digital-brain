import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { TotpSetupPanel } from "@/components/mfa-setup";
import { getMfaOverview } from "@/lib/auth/mfa";
import { safeInternalPath } from "@/lib/auth/redirect";
import { getSessionState, pathForGate } from "@/lib/auth/session";

import { confirmRequiredSetupAction, startRequiredSetupAction } from "../actions";
import { MfaShell } from "../shell";

export const metadata: Metadata = { title: "MFA einrichten" };

/** MFA ist Pflicht, aber noch nicht eingerichtet: nur diese Seite und Abmelden. */
export default async function MfaRequiredSetupPage({ searchParams }: { searchParams: Promise<{ ziel?: string | string[] }> }) {
  const { ziel } = await searchParams;
  const target = safeInternalPath(Array.isArray(ziel) ? ziel[0] : ziel);
  const state = await getSessionState();
  if (!state) redirect("/login");
  if (state.gate !== "setup") redirect(pathForGate(state.gate, target));
  const overview = await getMfaOverview(state.actor.userId);

  return (
    <MfaShell title="MFA einrichten" email={state.email}>
      <section className="card flex flex-col gap-3">
        <p className="muted">Für diese Instanz ist ein zweiter Faktor Pflicht. Bitte richte ihn jetzt ein.</p>
        <TotpSetupPanel
          pending={overview.pending}
          startAction={startRequiredSetupAction}
          confirmAction={confirmRequiredSetupAction}
          doneHref={target}
          doneLabel={target === "/" ? "Weiter zur Übersicht" : "Weiter"}
        />
      </section>
    </MfaShell>
  );
}
