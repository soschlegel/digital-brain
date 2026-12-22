"use server";

import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { setCaptureInbox } from "@/lib/capture/settings";

/** Eingang des Schnelleingangs setzen bzw. (leer) entfernen. Prüfung und Rechte im Dienst. */
export async function setCaptureInboxAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const actor = await requireActor();
    const inbox = await setCaptureInbox(actor, form.get("clear") === "1" ? "" : field(form, "target"));
    return { message: inbox.state === "ok" ? `Eingang: „${inbox.label}“.` : "Kein fester Eingang — die App fragt wie bisher nach dem Ort." };
  });
  if (res.ok) {
    revalidatePath("/einstellungen/eingang");
    revalidatePath("/");
  }
  return res;
}
