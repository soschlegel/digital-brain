"use server";

import { revalidatePath } from "next/cache";

import { runAction, type ActionState } from "@/lib/action";
import { requireAdmin } from "@/lib/auth/session";
import { setMailInboxEnabled } from "@/lib/mail/settings";

/** Posteingang (E-Mail per IMAP) für die Instanz ein- bzw. ausschalten. */
export async function setMailInboxAction(enabled: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setMailInboxEnabled(await requireAdmin(), enabled);
    return {
      message: enabled
        ? "Posteingang ist eingeschaltet. Jede Person verbindet ihr Postfach unter Einstellungen → Posteingang."
        : "Posteingang ist ausgeschaltet.",
    };
  });
  // Navigation, Einstellungen, Datenschutzerklärung und Verwaltung hängen am Schalter.
  revalidatePath("/", "layout");
  return res;
}
