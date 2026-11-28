"use server";

/**
 * Actions der halben Sitzung: zweiten Faktor bestätigen bzw. bei
 * MFA-Pflicht einrichten. Jede prüft über `requirePendingSession`, dass die
 * Sitzung wirklich in diesem Zustand ist.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { field, runAction, type ActionState } from "@/lib/action";
import { confirmTotpSetup, startTotpSetup, verifySessionRecoveryCode, verifySessionTotp } from "@/lib/auth/mfa";
import { safeInternalPath } from "@/lib/auth/redirect";
import { requirePendingSession } from "@/lib/auth/session";

import type { CodesActionState } from "./types";

export async function verifyTotpAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const s = await requirePendingSession(["verify"]);
    await verifySessionTotp({ actor: s.actor, sessionId: s.sessionId }, field(form, "code"));
  });
  // Zurück zur ursprünglich aufgerufenen Seite (nur interne Pfade).
  if (res.ok) redirect(safeInternalPath(field(form, "ziel")));
  return res;
}

export async function verifyRecoveryCodeAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const s = await requirePendingSession(["verify"]);
    await verifySessionRecoveryCode({ actor: s.actor, sessionId: s.sessionId }, field(form, "recoveryCode"));
  });
  if (res.ok) redirect(safeInternalPath(field(form, "ziel")));
  return res;
}

export async function startRequiredSetupAction(_s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const s = await requirePendingSession(["setup"]);
    await startTotpSetup(s.actor);
  });
  revalidatePath("/mfa/einrichten");
  return res;
}

export async function confirmRequiredSetupAction(_s: CodesActionState, form: FormData): Promise<CodesActionState> {
  let codes: string[] | undefined;
  const res = await runAction(async () => {
    const s = await requirePendingSession(["setup"]);
    codes = await confirmTotpSetup({ actor: s.actor, sessionId: s.sessionId }, field(form, "code"));
  });
  return { ...res, codes };
}
