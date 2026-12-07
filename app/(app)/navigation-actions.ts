"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireActor } from "@/lib/auth/session";
import { setProjectHidden } from "@/lib/navigation/hidden";
import { setProjectPin } from "@/lib/navigation/service";

const id = z.string().min(1).max(64);

/** Projekt in der Seitenleiste anheften bzw. lösen. */
export async function setPinAction(projectId: string, pinned: boolean): Promise<{ ok: boolean }> {
  const input = z.object({ projectId: id, pinned: z.boolean() }).safeParse({ projectId, pinned });
  if (!input.success) return { ok: false };
  try {
    await setProjectPin(await requireActor(), input.data.projectId, input.data.pinned);
  } catch {
    return { ok: false };
  }
  // Seitenleiste (App-Layout) und Projektkopf neu rendern.
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Projekt für sich ausblenden bzw. wieder einblenden (rein persönlich). */
export async function setHiddenAction(projectId: string, hidden: boolean): Promise<{ ok: boolean }> {
  const input = z.object({ projectId: id, hidden: z.boolean() }).safeParse({ projectId, hidden });
  if (!input.success) return { ok: false };
  try {
    await setProjectHidden(await requireActor(), input.data.projectId, input.data.hidden);
  } catch {
    return { ok: false };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Wie setHiddenAction, als Formular-Action (geht ohne JavaScript; Einstellungen, Projektkopf). */
export async function setHiddenFormAction(form: FormData): Promise<void> {
  const input = z.object({ projectId: id, hidden: z.enum(["0", "1"]) }).safeParse({ projectId: form.get("projectId"), hidden: form.get("hidden") });
  if (!input.success) return;
  try {
    await setProjectHidden(await requireActor(), input.data.projectId, input.data.hidden === "1");
  } catch {
    return;
  }
  revalidatePath("/", "layout");
}
