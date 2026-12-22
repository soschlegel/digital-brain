"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { errorMessage } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { parseMoveTargetField } from "@/lib/content/move";
import { moveMany, moveManyItem, MOVE_MANY_MAX, previewMoveMany, type MoveManyReport } from "@/lib/content/move-many";
import type { MoveChoiceProject } from "@/lib/content/move-text";
import { listMoveChoices } from "@/lib/places/choices";

/**
 * Server Actions des Sammel-Verschiebens in den Listen (Auswahlmodus,
 * components/content/bulk/). Sie lesen nur die Eingabe (zod) und rufen
 * lib/content/move-many.ts — die Rechte prüfen die Verschiebe-Dienste über
 * lib/access.
 */

export type MoveManyActionResult = { ok: true; report: MoveManyReport } | { ok: false; error: string };

const request = z.object({
  items: z.array(moveManyItem).min(1).max(MOVE_MANY_MAX),
  /** Wert der Ortswahl `<projektId>|<topicId>`. */
  target: z.string().min(1).max(210),
  takeAttachments: z.boolean(),
});

async function run(raw: unknown, fn: typeof previewMoveMany): Promise<MoveManyActionResult> {
  try {
    const actor = await requireActor();
    const r = request.parse(raw);
    const report = await fn(actor, { items: r.items, target: parseMoveTargetField(r.target), takeAttachments: r.takeAttachments });
    return { ok: true, report };
  } catch (err) {
    const msg = errorMessage(err);
    if (msg === null) throw err;
    return { ok: false, error: msg };
  }
}

/** Ziele der Ortswahl — erst beim Öffnen von „Verschieben …“ geladen. */
export async function moveManyChoicesAction(): Promise<MoveChoiceProject[]> {
  return listMoveChoices(await requireActor());
}

/** Vorschau: ändert nichts. */
export async function previewMoveManyAction(raw: unknown): Promise<MoveManyActionResult> {
  return run(raw, previewMoveMany);
}

export async function moveManyAction(raw: unknown): Promise<MoveManyActionResult> {
  const res = await run(raw, moveMany);
  if (res.ok && res.report.counts.move > 0) revalidatePath("/projekte", "layout");
  return res;
}
