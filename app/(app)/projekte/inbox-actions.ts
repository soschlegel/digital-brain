"use server";

import { revalidatePath } from "next/cache";

import { errorMessage, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { markAllInboxReviewed, markInbox, markInboxInput, markInboxOne, type InboxType, type MarkInboxReport } from "@/lib/inbox/service";

/**
 * Server Actions „Eingang durchsehen“ (lib/inbox): lesen nur die Eingabe und
 * rufen den Dienst — Rechte (EDITOR am Ort, Archiv) prüft er über lib/access,
 * die Eingabe prüft zod im Dienst.
 */

/** Detailseite, „Mehr“: ein Eintrag gesichtet bzw. wieder neu. */
export async function setInboxReviewedAction(type: InboxType, id: string, reviewed: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const changed = await markInboxOne(await requireActor(), type, id, reviewed);
    return { message: !changed ? "War schon so." : reviewed ? "Als gesichtet markiert." : "Wieder als neu markiert." };
  });
  if (res.ok) revalidatePath("/projekte", "layout");
  return res;
}

export type MarkInboxActionResult = { ok: true; report: MarkInboxReport } | { ok: false; error: string };

/** Auswahlmodus der Listen: mehrere als gesichtet markieren. */
export async function markInboxManyAction(raw: unknown): Promise<MarkInboxActionResult> {
  try {
    const input = markInboxInput.parse({ items: (raw as { items?: unknown } | null)?.items, reviewed: true });
    const report = await markInbox(await requireActor(), input);
    if (report.changed.length) revalidatePath("/projekte", "layout");
    return { ok: true, report };
  } catch (err) {
    const msg = errorMessage(err);
    if (msg === null) throw err;
    return { ok: false, error: msg };
  }
}

/** Einstellungen → Schnelleingang: „Alles bisherige als gesichtet markieren“. */
export async function markAllInboxReviewedAction(_s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await markAllInboxReviewed(await requireActor());
    const n = r.counts.note + r.counts.link + r.counts.file;
    return { message: n === 0 ? "Es gab nichts Neues." : n === 1 ? "1 Eintrag als gesichtet markiert." : `${n} Einträge als gesichtet markiert.` };
  });
  if (res.ok) {
    revalidatePath("/einstellungen/eingang");
    revalidatePath("/projekte", "layout");
  }
  return res;
}
