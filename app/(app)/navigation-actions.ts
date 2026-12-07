"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireActor } from "@/lib/auth/session";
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
