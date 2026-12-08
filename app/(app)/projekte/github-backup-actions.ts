"use server";

import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { removeGithubBackup, requestGithubBackup, saveGithubBackup } from "@/lib/github-backup/service";

/** Sicherungsziel einrichten oder ändern (Verwalter; Prüfung im Dienst, dort auch die GitHub-API). */
export async function saveGithubBackupAction(projectId: string, topicId: string | null, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const t = await saveGithubBackup(await requireActor(), { projectId, topicId }, { repo: field(form, "repo"), branch: field(form, "branch"), token: field(form, "token") });
    return { message: `Gespeichert: ${t.label} ist privat und das Token darf schreiben.` };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

export async function removeGithubBackupAction(projectId: string, topicId: string | null, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await removeGithubBackup(await requireActor(), { projectId, topicId });
    return { message: "Sicherungsziel entfernt." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

/** „Jetzt sichern“ (ab EDITOR). */
export async function runGithubBackupAction(projectId: string, topicId: string | null, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await requestGithubBackup(await requireActor(), { projectId, topicId });
    return { message: r.queued ? "Sicherung ist eingereiht." : "Eine Sicherung läuft schon oder ist eingereiht." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}
