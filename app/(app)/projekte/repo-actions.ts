"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { createRepo, deleteRepo, moveRepo, rebuildRepoIndex, syncMirrorNow, updateRepo, type UpdateRepoInput } from "@/lib/git/service";
import { repoHref, repoSettingsHref } from "@/lib/git/links";
import { forcePushToTargetNow, pullFromPushTarget, pushToTargetNow, removePushTarget, savePushTarget } from "@/lib/git/push-mirror-service";
import { createRepoToken, deleteEndedRepoTokens, deleteRepoToken, revokeRepoToken } from "@/lib/git/repo-tokens";
import { REPO_TOKEN_DEFAULT_DAYS } from "@/lib/auth/repo-token-format";
import { parseMoveTargetField } from "@/lib/content/move";
import { prisma } from "@/lib/prisma";

/**
 * Server Actions der Repo-Seiten: lesen nur das Formular und rufen die
 * Dienste (lib/git/service.ts). Rechte prüfen die Dienste.
 */

async function placeOf(repoId: string) {
  const r = await prisma.repo.findUnique({ where: { id: repoId }, select: { slug: true, project: { select: { slug: true } }, topic: { select: { slug: true } } } });
  return r ? { place: { projectSlug: r.project.slug, topicSlug: r.topic?.slug }, slug: r.slug } : null;
}

function safeReturn(path: string): string {
  return /^\/projekte\/[^/\\]/.test(path) ? path : "/projekte";
}

function interval(form: FormData): number | null {
  const v = Number(field(form, "syncIntervalMinutes"));
  return Number.isInteger(v) && v > 0 ? v : null;
}

export async function createRepoAction(place: { projectId: string; topicId: string | null }, _s: ActionState, form: FormData): Promise<ActionState> {
  let target = "";
  const res = await runAction(async () => {
    const kind = field(form, "kind") === "MIRROR" ? "MIRROR" : "HOSTED";
    const common = {
      projectId: place.projectId,
      topicId: place.topicId,
      name: field(form, "name"),
      slug: field(form, "slug").trim() || undefined,
      description: field(form, "description"),
    };
    const repo = await createRepo(
      await requireActor(),
      kind === "HOSTED"
        ? { kind, ...common, defaultBranch: field(form, "defaultBranch").trim() || "main" }
        : { kind, ...common, remoteUrl: field(form, "remoteUrl"), accessToken: field(form, "accessToken") || null, syncIntervalMinutes: interval(form) },
    );
    target = repoHref({ projectSlug: repo.projectSlug, topicSlug: repo.topicSlug }, repo.slug);
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(target);
}

export async function updateRepoAction(repoId: string, kind: "HOSTED" | "MIRROR", _s: ActionState, form: FormData): Promise<ActionState> {
  let target = "";
  const res = await runAction(async () => {
    const input: UpdateRepoInput = {
      name: field(form, "name"),
      slug: field(form, "slug"),
      description: field(form, "description"),
    };
    if (kind === "HOSTED") {
      if (field(form, "defaultBranch")) input.defaultBranch = field(form, "defaultBranch");
    } else {
      input.remoteUrl = field(form, "remoteUrl");
      input.syncIntervalMinutes = interval(form);
      if (form.get("removeToken") === "on") input.accessToken = null;
      else if (field(form, "accessToken").trim()) input.accessToken = field(form, "accessToken");
    }
    const repo = await updateRepo(await requireActor(), repoId, input);
    target = repoSettingsHref({ projectSlug: repo.projectSlug, topicSlug: repo.topicSlug }, repo.slug);
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(`${target}?gespeichert=1`);
}

export async function moveRepoAction(repoId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  let target = "";
  let cross = false;
  const res = await runAction(async () => {
    const raw = field(form, "target");
    const wanted = raw ? parseMoveTargetField(raw) : { topicId: field(form, "topicId") || null };
    const before = await prisma.repo.findUnique({ where: { id: repoId }, select: { projectId: true } });
    const repo = await moveRepo(await requireActor(), repoId, wanted);
    cross = Boolean(before) && before!.projectId !== repo.projectId;
    target = repoSettingsHref({ projectSlug: repo.projectSlug, topicSlug: repo.topicSlug }, repo.slug);
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(`${target}?verschoben=${cross ? "projekt" : "1"}`);
}

export async function deleteRepoAction(repoId: string, listPath: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await deleteRepo(await requireActor(), repoId);
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(safeReturn(listPath));
}

export async function syncMirrorAction(repoId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await syncMirrorNow(await requireActor(), repoId);
    return { message: "Abruf eingestellt." };
  });
  const p = await placeOf(repoId);
  if (p) revalidatePath(repoHref(p.place, p.slug));
  return res;
}

// ---------------------------------------------------------------------------
// Push-Ziel (lib/git/push-mirror-service.ts — Rechte prüft der Dienst)
// ---------------------------------------------------------------------------

async function revalidateRepo(repoId: string) {
  const p = await placeOf(repoId);
  if (p) {
    revalidatePath(repoHref(p.place, p.slug));
    revalidatePath(repoSettingsHref(p.place, p.slug));
  }
}

/** Push-Ziel einrichten oder ändern (Verwalter). Leeres Token-Feld = bisheriges Token bleibt. */
export async function savePushTargetAction(repoId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const t = await savePushTarget(await requireActor(), repoId, {
      url: field(form, "url"),
      username: field(form, "username"),
      token: field(form, "token") || undefined,
      removeToken: form.get("removeToken") === "on",
      enabled: form.get("enabled") === "on",
    });
    return { message: t.enabled ? "Gespeichert — die Übertragung ist eingereiht." : "Gespeichert (ausgeschaltet)." };
  });
  await revalidateRepo(repoId);
  return res;
}

export async function removePushTargetAction(repoId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await removePushTarget(await requireActor(), repoId);
    return { message: "Push-Ziel entfernt." };
  });
  await revalidateRepo(repoId);
  return res;
}

/** „Jetzt übertragen“ (ab EDITOR). */
export async function pushToTargetAction(repoId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await pushToTargetNow(await requireActor(), repoId);
    return { message: "Übertragung ist eingereiht." };
  });
  await revalidateRepo(repoId);
  return res;
}

/** „Stand vom Ziel holen“ (EDITOR, Web). */
export async function pullFromTargetAction(repoId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await pullFromPushTarget(await requireActor(), repoId);
    const short = r.commit.slice(0, 8);
    switch (r.result) {
      case "same":
        return { message: "Brain und Ziel stehen schon gleich." };
      case "ahead":
        return { message: "Das Brain ist schon weiter als das Ziel — nichts zu holen. „Jetzt übertragen“ schickt den Stand hin." };
      case "fast-forward":
        return { message: `Brain-Branch „${r.branch}“ auf ${short} nachgezogen.` };
      case "branch":
        return {
          message: `Ziel-Stand liegt jetzt im Branch „${r.targetBranch}“ (${short}). Mit Git zusammenführen (git fetch, git merge origin/${r.targetBranch}, git push) — danach überträgt das Brain wieder direkt.`,
        };
    }
  });
  await revalidateRepo(repoId);
  return res;
}

/** „Brain-Stand erzwingen“ (Verwalter, mit Rückfrage). */
export async function forcePushTargetAction(repoId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await forcePushToTargetNow(await requireActor(), repoId, { confirm: field(form, "confirm") === "ja" });
    return { message: `Ziel überschrieben: steht jetzt auf ${r.commit.slice(0, 8)} (vorher ${r.previousRemote.slice(0, 8)}).` };
  });
  await revalidateRepo(repoId);
  return res;
}

export async function rebuildRepoIndexAction(repoId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await rebuildRepoIndex(await requireActor(), repoId);
    return { message: "Index wird neu aufgebaut." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

// ---------------------------------------------------------------------------
// Zugriffstokens (lib/git/repo-tokens.ts — Rechte prüft der Dienst, Regel 9)
// ---------------------------------------------------------------------------

/** Neues Token; der Klartext geht genau einmal als `secret` an das Formular zurück. */
export async function createRepoTokenAction(repoId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const created = await createRepoToken(await requireActor(), repoId, {
      name: field(form, "name"),
      access: field(form, "access") === "WRITE" ? "WRITE" : "READ",
      days: Number(field(form, "days") || REPO_TOKEN_DEFAULT_DAYS),
    });
    return { secret: created.secret, message: "Token angelegt." };
  });
  await revalidateRepo(repoId);
  return res;
}

export async function revokeRepoTokenAction(repoId: string, tokenId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await revokeRepoToken(await requireActor(), tokenId);
    return { message: "Widerrufen." };
  });
  await revalidateRepo(repoId);
  return res;
}

/** Löscht ein Token endgültig; `repoId` dient nur dem Neuladen der Seite — die Rechte hängen am Token selbst. */
export async function deleteRepoTokenAction(repoId: string, tokenId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await deleteRepoToken(await requireActor(), tokenId);
    return { message: "Gelöscht." };
  });
  await revalidateRepo(repoId);
  return res;
}

/** Löscht alle beendeten Tokens des Repos, die die Person verwalten darf — was „beendet“ ist, entscheidet der Dienst. */
export async function deleteEndedRepoTokensAction(repoId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const n = await deleteEndedRepoTokens(await requireActor(), repoId);
    return { message: n === 1 ? "1 Token gelöscht." : `${n} Tokens gelöscht.` };
  });
  await revalidateRepo(repoId);
  return res;
}
