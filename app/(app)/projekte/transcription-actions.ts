"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { referenceHref } from "@/lib/content/reference-parse";
import { cancelTranscription, requestTranscription, transcriptToNote } from "@/lib/transcription/service";

/** „Transkribieren“ / „Neu transkribieren“ (EDITOR; Prüfung im Dienst). */
export async function requestTranscriptionAction(fileId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await requestTranscription(await requireActor(), fileId);
    return { message: r.already ? "Läuft bereits." : "Eingereiht." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

export async function cancelTranscriptionAction(fileId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const done = await cancelTranscription(await requireActor(), fileId);
    return { message: done ? "Abgebrochen." : "Es lief nichts mehr." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

/** „Als Notiz übernehmen“: Notiz am Ort der Datei anlegen und öffnen. */
export async function transcriptToNoteAction(fileId: string, version: number | null, _s: ActionState): Promise<ActionState> {
  let target: string | null = null;
  const res = await runAction(async () => {
    const note = await transcriptToNote(await requireActor(), fileId, version ?? undefined);
    target = referenceHref({ type: "NOTE", id: note.noteId });
  });
  if (target) redirect(target);
  return res;
}
