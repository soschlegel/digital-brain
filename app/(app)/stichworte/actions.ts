"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { errorMessage, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { adoptTextTags } from "@/lib/tags/adopt";
import { TAG_SOURCE_TYPES } from "@/lib/tags/normalize";
import { addSourceTags, removeSourceTag, type SourceTagView } from "@/lib/tags/service";

/**
 * Server Actions der Stichwort-Etiketten (components/tags/tag-editor.tsx).
 * Rechte prüft lib/tags/service.ts über lib/access (EDITOR am Ort, nicht im
 * Archiv); hier nur Eingaben prüfen und das Ergebnis zurückgeben.
 */
export type TagActionResult = { ok: true; tags: SourceTagView[] } | { ok: false; error: string };

const input = z.object({ type: z.enum(TAG_SOURCE_TYPES), id: z.string().min(1).max(100), value: z.string().min(1).max(200) });

async function run(fn: () => Promise<SourceTagView[]>): Promise<TagActionResult> {
  try {
    const tags = await fn();
    // Listen und Stichwort-Seiten zeigen die Etiketten mit.
    revalidatePath("/", "layout");
    return { ok: true, tags };
  } catch (err) {
    const msg = errorMessage(err);
    if (msg === null) throw err;
    return { ok: false, error: msg };
  }
}

export async function addTagAction(type: string, id: string, name: string): Promise<TagActionResult> {
  return run(async () => {
    const a = input.parse({ type, id, value: name });
    return (await addSourceTags(await requireActor(), a.type, a.id, [a.value])).tags;
  });
}

export async function removeTagAction(type: string, id: string, key: string): Promise<TagActionResult> {
  return run(async () => {
    const a = input.parse({ type, id, value: key });
    return (await removeSourceTag(await requireActor(), a.type, a.id, a.value)).tags;
  });
}

/** Projekt-Einstellungen: „#wort“ im vorhandenen Text als Stichworte übernehmen (Rechte: lib/tags/adopt.ts). */
export async function adoptTextTagsAction(projectId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await adoptTextTags(await requireActor(), z.string().min(1).max(100).parse(projectId));
    const what = `${r.notes} Notiz${r.notes === 1 ? "" : "en"} und ${r.links} Link${r.links === 1 ? "" : "s"} durchgesehen`;
    return {
      message: `${what}, bei ${r.changed} Stichworte ergänzt.${r.more ? " Sehr viele Einträge: Nur die ersten 5000 je Art wurden durchgesehen." : ""}`,
    };
  });
  revalidatePath("/", "layout");
  return res;
}
