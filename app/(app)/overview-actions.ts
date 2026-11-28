"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { noteHref } from "@/lib/content/links";
import { createQuickNote, QUICK_NOTE_TARGET_COOKIE } from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";

export type QuickNoteState = ActionState & { href?: string };

/**
 * Schnellnotiz der Übersicht: liest nur das Formular und ruft den Dienst
 * (Rechte prüft createNote). Merkt sich das Ziel als Vorauswahl.
 */
export async function quickNoteAction(_s: QuickNoteState, form: FormData): Promise<QuickNoteState> {
  let href: string | undefined;
  const target = field(form, "target");
  const res = await runAction(async () => {
    const note = await createQuickNote(await requireActor(), { target, title: field(form, "title"), content: field(form, "content") });
    const place = await prisma.note.findUnique({ where: { id: note.id }, select: { project: { select: { slug: true } }, topic: { select: { slug: true } } } });
    if (place) href = noteHref({ projectSlug: place.project.slug, topicSlug: place.topic?.slug }, note.id);
    return { message: `Notiz „${note.title}“ angelegt.` };
  });
  if (res.ok) {
    (await cookies()).set(QUICK_NOTE_TARGET_COOKIE, target, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
    revalidatePath("/");
    revalidatePath("/projekte", "layout");
  }
  return { ...res, href };
}
