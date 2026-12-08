"use server";

import { revalidatePath } from "next/cache";

import { runAction, type ActionState } from "@/lib/action";
import { requireAdmin } from "@/lib/auth/session";
import { setPublicSharingEnabled } from "@/lib/shares/settings";

/** Öffentliche Teilen-Links für die Instanz ein- bzw. ausschalten (Prüfung auf Admin im Dienst). */
export async function setPublicSharingAction(enabled: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setPublicSharingEnabled(await requireAdmin(), enabled);
    return {
      message: enabled
        ? "Öffentliche Links sind eingeschaltet."
        : "Öffentliche Links sind ausgeschaltet. Vorhandene Links liefern jetzt „nicht gefunden“.",
    };
  });
  // Menüs, Einstellungsleiste, Datenschutzerklärung und Detailseiten hängen am Schalter.
  revalidatePath("/", "layout");
  return res;
}
