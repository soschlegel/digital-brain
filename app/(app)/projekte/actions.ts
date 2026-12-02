"use server";

import type { MemberRole } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import {
  addProjectMemberByEmail,
  addTopicMemberByEmail,
  createProject,
  createTopic,
  deleteProject,
  deleteTopic,
  removeProjectMember,
  removeTopicMember,
  setProjectMember,
  setProjectPrivacy,
  setTopicMember,
  updateProject,
  updateTopic,
} from "@/lib/projects/service";

function projectFields(form: FormData) {
  const slug = field(form, "slug").trim();
  return { name: field(form, "name"), description: field(form, "description"), slug: slug || undefined };
}

export async function createProjectAction(_s: ActionState, form: FormData): Promise<ActionState> {
  let slug = "";
  const res = await runAction(async () => {
    const actor = await requireActor();
    slug = (await createProject(actor, { ...projectFields(form), isPrivate: form.get("isPrivate") === "on" })).slug;
  });
  if (!res.ok) return res;
  revalidatePath("/projekte");
  redirect(`/projekte/${slug}`);
}

/** Privat ein-/ausschalten (nur Eigentümer, Prüfung im Dienst). */
export async function setProjectPrivacyAction(projectId: string, isPrivate: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setProjectPrivacy(await requireActor(), projectId, isPrivate);
    return { message: isPrivate ? "Das Projekt ist jetzt privat." : "Das Projekt ist nicht mehr privat." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

export async function updateProjectAction(projectId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  let slug = "";
  const res = await runAction(async () => {
    const actor = await requireActor();
    slug = (await updateProject(actor, projectId, projectFields(form))).slug;
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(`/projekte/${slug}`);
}

export async function deleteProjectAction(projectId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await deleteProject(await requireActor(), projectId);
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect("/projekte");
}

export async function createTopicAction(projectId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await createTopic(await requireActor(), projectId, projectFields(form));
    return { message: "Topic angelegt." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

async function topicPath(topicId: string): Promise<string> {
  const t = await prisma.topic.findUnique({ where: { id: topicId }, select: { slug: true, project: { select: { slug: true } } } });
  return t ? `/projekte/${t.project.slug}/topics/${t.slug}` : "/projekte";
}

export async function updateTopicAction(topicId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await updateTopic(await requireActor(), topicId, projectFields(form));
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(await topicPath(topicId));
}

export async function deleteTopicAction(topicId: string, _s: ActionState): Promise<ActionState> {
  const t = await prisma.topic.findUnique({ where: { id: topicId }, select: { project: { select: { slug: true } } } });
  const res = await runAction(async () => {
    await deleteTopic(await requireActor(), topicId);
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(t ? `/projekte/${t.project.slug}` : "/projekte");
}

function memberFields(form: FormData) {
  return { userId: field(form, "userId"), email: field(form, "email").trim(), role: field(form, "role") as MemberRole };
}

/** Rolle ändern (Mitgliederliste, per Id) oder hinzufügen (per E-Mail bzw. für Admins per Auswahl). */
export async function setProjectMemberAction(projectId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const { userId, email, role } = memberFields(form);
  const res = await runAction(async () => {
    const actor = await requireActor();
    if (email) await addProjectMemberByEmail(actor, projectId, email, role);
    else await setProjectMember(actor, projectId, userId, role);
    return { message: "Gespeichert." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

export async function removeProjectMemberAction(projectId: string, userId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await removeProjectMember(await requireActor(), projectId, userId);
  });
  revalidatePath("/projekte", "layout");
  return res;
}

export async function setTopicMemberAction(topicId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const { userId, email, role } = memberFields(form);
  const res = await runAction(async () => {
    const actor = await requireActor();
    if (email) await addTopicMemberByEmail(actor, topicId, email, role);
    else await setTopicMember(actor, topicId, userId, role);
    return { message: "Gespeichert." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

export async function removeTopicMemberAction(topicId: string, userId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await removeTopicMember(await requireActor(), topicId, userId);
  });
  revalidatePath("/projekte", "layout");
  return res;
}
