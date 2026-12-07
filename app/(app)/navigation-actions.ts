"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireActor } from "@/lib/auth/session";
import { recordVisit, setProjectPin } from "@/lib/navigation/service";

const id = z.string().min(1).max(64);
const visitInput = z.object({ projectId: id, topicId: id.nullable() });

/**
 * Besuch eines Orts merken (Punkt „Neues“ in der Seitenleiste). Aufgerufen
 * beim Öffnen von Projekt bzw. Topic aus dem Browser — nicht beim Rendern,
 * weil Next.js Links im Voraus lädt und sonst jeder sichtbare Link als
 * besucht gälte. Fehler (z. B. inzwischen unsichtbar) bleiben still.
 */
export async function recordVisitAction(projectId: string, topicId: string | null): Promise<void> {
  const input = visitInput.safeParse({ projectId, topicId });
  if (!input.success) return;
  try {
    await recordVisit(await requireActor(), input.data);
  } catch {
    // Nichts zu melden: Der Punkt bleibt dann eben stehen.
  }
}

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
