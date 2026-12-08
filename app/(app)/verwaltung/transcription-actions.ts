"use server";

import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireAdmin } from "@/lib/auth/session";
import { deleteModel, requestModelDownload, setLocalSettings } from "@/lib/transcription/settings";

/** „Transkription auf diesem Server“: Schalter, Modellgröße, Sprache (Admin; Prüfung im Dienst). */
export async function setLocalTranscriptionAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const s = await setLocalSettings(await requireAdmin(), {
      enabled: form.get("enabled") === "on",
      model: field(form, "model") as "base",
      language: field(form, "language") as "de",
    });
    return { message: s.enabled ? "Gespeichert. Transkription auf diesem Server ist eingeschaltet." : "Gespeichert. Transkription auf diesem Server ist aus." };
  });
  // Ort-Einstellungen und Datei-Seiten hängen am Schalter.
  revalidatePath("/", "layout");
  return res;
}

export async function downloadModelAction(model: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await requestModelDownload(await requireAdmin(), model);
    return { message: "Wird geladen … der Stand erscheint hier." };
  });
  revalidatePath("/verwaltung");
  return res;
}

export async function deleteModelAction(model: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await deleteModel(await requireAdmin(), model);
    return { message: "Modell gelöscht." };
  });
  revalidatePath("/", "layout");
  return res;
}
