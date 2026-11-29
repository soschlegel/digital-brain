"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { getSessionState } from "@/lib/auth/session";
import { deviceLabel } from "@/lib/drops/device";
import { UnauthenticatedError } from "@/lib/errors";
import { QUICK_NOTE_TARGET_COOKIE } from "@/lib/overview/service";
import { bookmarkHref, noteHref, folderHref } from "@/lib/content/links";
import { prisma } from "@/lib/prisma";
import { shareToBookmark, shareToPlace, shareToTransfer } from "@/lib/share/service";
import { deleteShare, loadShare, type ShareOwner } from "@/lib/share/staging";

/**
 * Bestätigung auf /teilen/<id>: erst hier wird das Geteilte gespeichert.
 * Server Actions prüfen Herkunft (Next.js) und Sitzung; die Zwischenablage
 * gehört nur dieser Sitzung (lib/share/staging.ts).
 */
async function currentOwner() {
  const state = await getSessionState();
  if (!state || state.gate !== "ok") throw new UnauthenticatedError();
  const owner: ShareOwner = { userId: state.actor.userId, sessionId: state.sessionId };
  return { actor: state.actor, owner };
}

export async function shareToTransferAction(id: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const { actor, owner } = await currentOwner();
    await shareToTransfer(actor, owner, id, { deviceLabel: deviceLabel((await headers()).get("user-agent")) });
  });
  if (res.ok) redirect("/transfer?geteilt=1");
  return res;
}

export async function shareToPlaceAction(id: string, _s: ActionState, form: FormData): Promise<ActionState> {
  let href = "/";
  const target = field(form, "target");
  const res = await runAction(async () => {
    const { actor, owner } = await currentOwner();
    const r = await shareToPlace(actor, owner, id, { target, title: field(form, "title") });
    const [project, topic] = await Promise.all([
      prisma.project.findUnique({ where: { id: r.projectId }, select: { slug: true } }),
      r.topicId ? prisma.topic.findUnique({ where: { id: r.topicId }, select: { slug: true } }) : null,
    ]);
    if (project) {
      const place = { projectSlug: project.slug, topicSlug: topic?.slug };
      href = r.fileIds.length > 0 ? folderHref(place, "") : r.noteId ? noteHref(place, r.noteId) : noteHref(place);
    }
  });
  if (res.ok) {
    // Ziel als Vorauswahl merken — dasselbe Cookie wie die Schnellnotiz.
    (await cookies()).set(QUICK_NOTE_TARGET_COOKIE, target, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
    revalidatePath("/");
    redirect(href);
  }
  return res;
}

/** „Als Link speichern“: danach auf den Link-Eintrag (bei schon vorhandener Adresse mit Hinweis). */
export async function shareToBookmarkAction(id: string, _s: ActionState, form: FormData): Promise<ActionState> {
  let href = "/";
  const target = field(form, "target");
  const res = await runAction(async () => {
    const { actor, owner } = await currentOwner();
    const r = await shareToBookmark(actor, owner, id, { target, title: field(form, "title") });
    const [project, topic] = await Promise.all([
      prisma.project.findUnique({ where: { id: r.projectId }, select: { slug: true } }),
      r.topicId ? prisma.topic.findUnique({ where: { id: r.topicId }, select: { slug: true } }) : null,
    ]);
    if (project) href = `${bookmarkHref({ projectSlug: project.slug, topicSlug: topic?.slug }, r.bookmarkId)}${r.duplicate ? "?hinweis=schon" : ""}`;
  });
  if (res.ok) {
    (await cookies()).set(QUICK_NOTE_TARGET_COOKIE, target, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
    revalidatePath("/");
    redirect(href);
  }
  return res;
}

export async function discardShareAction(id: string): Promise<void> {
  const state = await getSessionState();
  if (state?.gate === "ok" && (await loadShare({ userId: state.actor.userId, sessionId: state.sessionId }, id))) await deleteShare(id);
  redirect("/");
}
