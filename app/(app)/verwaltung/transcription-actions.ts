"use server";

import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireAdmin } from "@/lib/auth/session";
import { deleteModel, requestModelDownload, setLocalSettings } from "@/lib/transcription/settings";

/** „Transkription auf diesem Server“ ein- bzw. ausschalten (Admin; Prüfung im Dienst). */
export async function setLocalTranscriptionEnabledAction(enabled: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setLocalSettings(await requireAdmin(), { enabled });
    return { message: enabled ? "Transkription auf diesem Server ist eingeschaltet." : "Transkription auf diesem Server ist ausgeschaltet." };
  });
  // Ort-Einstellungen, Datei-Seiten und Datenschutzerklärung hängen am Schalter.
  revalidatePath("/", "layout");
  return res;
}

/** Modellgröße und Sprache der Transkription auf diesem Server (Admin; Prüfung im Dienst). */
export async function setLocalTranscriptionAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await setLocalSettings(await requireAdmin(), {
      model: field(form, "model") as "base",
      language: field(form, "language") as "de",
    });
    return { message: "Gespeichert." };
  });
  // Datei-Seiten nennen das Modell.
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
