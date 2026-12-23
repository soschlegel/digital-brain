"use server";

import { revalidatePath } from "next/cache";

import { errorMessage, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { archiveMany, setEntryArchived, type ArchiveEntryType, type ArchiveManyReport } from "@/lib/content/archive";
import { setTopicArchived } from "@/lib/projects/archive";

/**
 * Server Actions „Archivieren“ einzelner Topics, Notizen und Links. Sie
 * lesen nur die Eingabe und rufen die Dienste (lib/content/archive.ts,
 * lib/projects/archive.ts) — Rechte und Vorrang des übergeordneten Archivs
 * prüft lib/access, die Eingabe zod im Dienst. Danach rendern Listen,
 * Zähler und Seitenleiste neu.
 */

/** Detailseite einer Notiz bzw. eines Links, „Mehr“ → Archiv. */
export async function setEntryArchivedAction(type: ArchiveEntryType, id: string, archived: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await setEntryArchived(await requireActor(), type, id, archived);
    const what = type === "note" ? "Die Notiz" : "Der Link";
    if (!r.changed) return { message: "War schon so." };
    return { message: archived ? `${what} ist archiviert und für alle schreibgeschützt.` : `${what} ist wiederhergestellt.` };
  });
  revalidatePath("/", "layout");
  return res;
}

export type ArchiveManyActionResult = { ok: true; report: ArchiveManyReport } | { ok: false; error: string };

/** Auswahlmodus der Listen: mehrere Notizen/Links archivieren bzw. wiederherstellen. */
export async function archiveManyAction(raw: unknown): Promise<ArchiveManyActionResult> {
  try {
    const report = await archiveMany(await requireActor(), raw as Parameters<typeof archiveMany>[1]);
    if (report.counts.done > 0) revalidatePath("/", "layout");
    return { ok: true, report };
  } catch (err) {
    const msg = errorMessage(err);
    if (msg === null) throw err;
    return { ok: false, error: msg };
  }
}

/** Topic-Einstellungen → Profil → Archiv (Rückfrage im Formular). */
export async function setTopicArchivedAction(topicId: string, archived: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await setTopicArchived(await requireActor(), topicId, archived);
    if (!r.changed) return { message: "War schon so." };
    return { message: archived ? "Das Topic ist archiviert und für alle schreibgeschützt." : "Das Topic ist wiederhergestellt." };
  });
  revalidatePath("/", "layout");
  return res;
}
