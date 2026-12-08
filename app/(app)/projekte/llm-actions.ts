"use server";

import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { setPlaceLlm } from "@/lib/llm/placement";
import { deleteSourceSummary, regenerateSourceSummary, requestSummaryBackfill, type SummarySourceType } from "@/lib/llm/summary";

/** KI-Auswertung eines Projekts bzw. Topics setzen (Verwalter; Prüfung im Dienst). */
export async function setPlaceLlmAction(projectId: string, topicId: string | null, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { summariesActive } = await setPlaceLlm(await requireActor(), { projectId, topicId }, {
      mode: field(form, "mode"),
      answers: form.get("answers") === "on",
      summaries: form.get("summaries") === "on",
      transcribe: form.get("transcribe") === "on",
      transcriptionMode: (field(form, "transcriptionMode") || "ENDPOINT_THEN_LOCAL") as "ENDPOINT_THEN_LOCAL",
      autoTranscribe: form.get("autoTranscribe") === "on",
    });
    // Bestand nachziehen (gedrosselt); neue Inhalte laufen ohnehin nach der Indexierung.
    if (summariesActive) await requestSummaryBackfill();
    return { message: summariesActive ? "Gespeichert. Vorhandene Inhalte werden nach und nach zusammengefasst." : "Gespeichert." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

export async function deleteSummaryAction(sourceType: SummarySourceType, sourceId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await deleteSourceSummary(await requireActor(), sourceType, sourceId);
    return { message: "Kurzfassung gelöscht." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

export async function regenerateSummaryAction(sourceType: SummarySourceType, sourceId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await regenerateSourceSummary(await requireActor(), sourceType, sourceId);
    return { message: "Wird neu erzeugt …" };
  });
  revalidatePath("/projekte", "layout");
  return res;
}
