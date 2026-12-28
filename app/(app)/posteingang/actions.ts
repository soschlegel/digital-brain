"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { errorMessage, field, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { noteHref } from "@/lib/content/links";
import { requireMailInbox } from "@/lib/mail/account";
import { clearMailCache } from "@/lib/mail/cache";
import { appendIsPublic, importMail } from "@/lib/mail/import";
import { QUICK_NOTE_TARGET_COOKIE } from "@/lib/overview/service";
import { setMailThreads } from "@/lib/preferences/service";
import { prisma } from "@/lib/prisma";

/**
 * Rückgabe von „Übernehmen“: bei schon (ganz) übernommenem Verlauf die
 * vorhandenen Notizen; bei teilweise übernommenem zusätzlich die Zahl der
 * neuen Mails (Auswahl „Neue Mails hinzufügen“ / „Als neue Notiz“).
 */
export type MailImportState = ActionState & {
  duplicate?: Array<{ noteId: string; at: string }>;
  partial?: { notes: Array<{ noteId: string; at: string }>; newMails: number; publicTopic: boolean };
};

/** „Aktualisieren“: Zwischenspeicher leeren; die Liste lädt danach frisch (begrenzt über `mailFetch`). */
export async function refreshInboxAction(): Promise<void> {
  const actor = await requireActor();
  await requireMailInbox(actor);
  clearMailCache(actor.userId);
  revalidatePath("/posteingang");
  redirect("/posteingang");
}

/** Schalter „Verläufe zusammenfassen“ (je Person gemerkt). */
export async function setMailThreadsAction(form: FormData): Promise<void> {
  const actor = await requireActor();
  await requireMailInbox(actor);
  await setMailThreads(actor, field(form, "on"));
  revalidatePath("/posteingang");
  redirect("/posteingang");
}

export async function importMailAction(ref: string, _s: MailImportState, form: FormData): Promise<MailImportState> {
  let href: string | null = null;
  const target = field(form, "target");
  const mode = field(form, "mode") === "append" ? "append" : "new";
  try {
    const actor = await requireActor();
    const r = await importMail(actor, {
      ref,
      target,
      title: field(form, "title"),
      // Anhänge kommen als Prüfwert (Text); Ziffern als Position (ältere Formulare).
      attachments: form.getAll("attachment").map((v) => (typeof v === "string" && /^\d{1,3}$/.test(v) ? Number(v) : String(v))),
      again: field(form, "again") === "1",
      mode,
      noteId: mode === "append" ? field(form, "noteId") : undefined,
    });
    const at = (list: Array<{ noteId: string; createdAt: Date }>) => list.map((e) => ({ noteId: e.noteId, at: e.createdAt.toISOString() }));
    if (r.status === "duplicate") return { ok: false, seq: Date.now(), duplicate: at(r.existing) };
    if (r.status === "partial") return { ok: false, seq: Date.now(), partial: { notes: at(r.existing), newMails: r.newMails, publicTopic: r.existing[0] ? await appendIsPublic(actor, r.existing[0].noteId) : false } };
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
  if (mode === "new") (await cookies()).set(QUICK_NOTE_TARGET_COOKIE, target, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/posteingang");
  redirect(href);
}
