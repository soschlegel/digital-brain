"use server";

import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { confirmTotpSetup, disableTotp, regenerateRecoveryCodes, startTotpSetup } from "@/lib/auth/mfa";
import { getSessionState, requireActor } from "@/lib/auth/session";

import type { CodesActionState } from "@/app/mfa/types";

const PATH = "/einstellungen/sicherheit";

export async function startSetupAction(_s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await startTotpSetup(await requireActor());
  });
  revalidatePath(PATH);
  return res;
}

export async function confirmSetupAction(_s: CodesActionState, form: FormData): Promise<CodesActionState> {
  let codes: string[] | undefined;
  const res = await runAction(async () => {
    const actor = await requireActor();
    // Die aktuelle Sitzung gilt nach dem Einrichten als bestätigt.
    const sessionId = (await getSessionState())?.sessionId;
    codes = await confirmTotpSetup({ actor, sessionId }, field(form, "code"));
  });
  return { ...res, codes };
}

export async function regenerateCodesAction(_s: CodesActionState, form: FormData): Promise<CodesActionState> {
  let codes: string[] | undefined;
  const res = await runAction(async () => {
    codes = await regenerateRecoveryCodes(await requireActor(), field(form, "code"));
  });
  return { ...res, codes };
}

export async function disableMfaAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await disableTotp(await requireActor(), field(form, "code"));
    return { message: "MFA ist abgeschaltet." };
  });
  revalidatePath(PATH);
  return res;
}
