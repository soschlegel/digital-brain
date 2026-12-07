"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { errorMessage, field, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { noteHref } from "@/lib/content/links";
import { requireMailInbox } from "@/lib/mail/account";
import { clearMailCache } from "@/lib/mail/cache";
import { importMail } from "@/lib/mail/import";
import { QUICK_NOTE_TARGET_COOKIE } from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";

/** Rückgabe von „Übernehmen“: bei schon übernommener Mail die vorhandenen Notizen. */
export type MailImportState = ActionState & { duplicate?: Array<{ noteId: string; at: string }> };

/** „Aktualisieren“: Zwischenspeicher leeren; die Liste lädt danach frisch (begrenzt über `mailFetch`). */
export async function refreshInboxAction(): Promise<void> {
  const actor = await requireActor();
  await requireMailInbox(actor);
  clearMailCache(actor.userId);
  revalidatePath("/posteingang");
  redirect("/posteingang");
}

export async function importMailAction(ref: string, _s: MailImportState, form: FormData): Promise<MailImportState> {
  let href: string | null = null;
  const target = field(form, "target");
  try {
    const actor = await requireActor();
    const r = await importMail(actor, {
      ref,
      target,
      title: field(form, "title"),
      attachments: form.getAll("attachment").map((v) => Number(v)),
      again: field(form, "again") === "1",
    });
    if (r.status === "duplicate") {
      return { ok: false, seq: Date.now(), duplicate: r.existing.map((e) => ({ noteId: e.noteId, at: e.createdAt.toISOString() })) };
    }
    const [project, topic] = await Promise.all([
      prisma.project.findUnique({ where: { id: r.projectId }, select: { slug: true } }),
      r.topicId ? prisma.topic.findUnique({ where: { id: r.topicId }, select: { slug: true } }) : null,
    ]);
    href = project ? noteHref({ projectSlug: project.slug, topicSlug: topic?.slug }, r.noteId) : `/verweis/notiz/${r.noteId}`;
  } catch (err) {
    const msg = errorMessage(err);
    if (msg === null) throw err;
    return { ok: false, seq: Date.now(), error: msg };
  }
  // Ziel als Vorauswahl merken — dasselbe Cookie wie Schnellnotiz und Teilen.
  (await cookies()).set(QUICK_NOTE_TARGET_COOKIE, target, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/posteingang");
  redirect(href);
}
