"use server";

import { revalidatePath } from "next/cache";

import { runAction, type ActionState } from "@/lib/action";
import { requireAdmin } from "@/lib/auth/session";
import { setBookmarkFetch } from "@/lib/bookmarks/fetch";

/** Abruf der Zielseiten gespeicherter Links für die Instanz ein- bzw. ausschalten. */
export async function setBookmarkFetchAction(enabled: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setBookmarkFetch(await requireAdmin(), enabled);
    return {
      message: enabled
        ? "Zielseiten werden abgerufen. Vorhandene Links werden nach und nach eingereiht."
        : "Abruf der Zielseiten ist ausgeschaltet.",
    };
  });
  // Link-Seiten, Datenschutzerklärung und Verwaltung hängen am Schalter.
  revalidatePath("/", "layout");
  return res;
}
