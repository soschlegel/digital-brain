"use server";

import { revalidatePath } from "next/cache";

import { runAction, type ActionState } from "@/lib/action";
import { requireAdmin } from "@/lib/auth/session";
import { setOcr } from "@/lib/insights/backfill";

/** Texterkennung für Scans und Fotos ein- bzw. ausschalten (lib/ocr). */
export async function setOcrAction(enabled: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setOcr(await requireAdmin(), enabled);
    return { message: enabled ? "Texterkennung eingeschaltet. Vorhandene Scans werden nach und nach gelesen." : "Texterkennung ausgeschaltet." };
  });
  revalidatePath("/", "layout");
  return res;
}
