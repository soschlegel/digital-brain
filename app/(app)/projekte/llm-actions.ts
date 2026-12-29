"use server";

import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { setPlaceLlm } from "@/lib/llm/placement";
import { dismissAiTask, requestSuggestBackfill, takeAiTask, type SuggestSourceType } from "@/lib/llm/suggest";
import { deleteSourceSummary, regenerateSourceSummary, requestSummaryBackfill, type SummarySourceType } from "@/lib/llm/summary";
import { readFileWithAi } from "@/lib/llm/vision";
import { retryOcr } from "@/lib/ocr/run";

/** KI-Auswertung eines Projekts bzw. Topics setzen (Verwalter; Prüfung im Dienst). */
export async function setPlaceLlmAction(projectId: string, topicId: string | null, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { summariesActive, suggestionsActive } = await setPlaceLlm(await requireActor(), { projectId, topicId }, {
      mode: field(form, "mode"),
      answers: form.get("answers") === "on",
      summaries: form.get("summaries") === "on",
      transcribe: form.get("transcribe") === "on",
      transcriptionMode: (field(form, "transcriptionMode") || "ENDPOINT_THEN_LOCAL") as "ENDPOINT_THEN_LOCAL",
      autoTranscribe: form.get("autoTranscribe") === "on",
      suggestions: form.get("suggestions") === "on",
      readImages: form.get("readImages") === "on",
    });
    // Bestand nachziehen (gedrosselt); neue Inhalte laufen ohnehin nach der Indexierung.
    if (summariesActive) await requestSummaryBackfill();
    if (suggestionsActive) await requestSuggestBackfill();
    return { message: summariesActive || suggestionsActive ? "Gespeichert. Vorhandene Inhalte werden nach und nach ausgewertet." : "Gespeichert." };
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

/** KI-Aufgabenvorschlag als Checkbox-Zeile übernehmen (EDITOR; Prüfung im Dienst). */
export async function takeAiTaskAction(sourceType: SuggestSourceType, sourceId: string, key: string): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await takeAiTask(await requireActor(), sourceType, sourceId, key);
    return { message: sourceType === "NOTE" ? "Als Aufgabe in die Notiz übernommen." : r.createdNote ? "In die neue Notiz „Aufgaben“ übernommen." : "In die Notiz „Aufgaben“ übernommen." };
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** KI-Aufgabenvorschlag verwerfen (EDITOR). */
export async function dismissAiTaskAction(sourceType: SuggestSourceType, sourceId: string, key: string): Promise<ActionState> {
  const res = await runAction(async () => {
    await dismissAiTask(await requireActor(), sourceType, sourceId, key);
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** „Mit KI lesen“: Scan bzw. Foto mit dem Bildmodell des Ortes lesen (EDITOR). */
export async function readWithAiAction(fileId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await readFileWithAi(await requireActor(), fileId);
    return { message: "Wird mit dem Bildmodell gelesen …" };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

/** „Erneut lesen“: Texterkennung ohne gelesene Seite neu starten (EDITOR; Prüfung im Dienst). */
export async function retryOcrAction(fileId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const started = await retryOcr(await requireActor(), fileId);
    return { message: started ? "Wird erneut gelesen …" : "Die Datei wird schon gelesen." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}
