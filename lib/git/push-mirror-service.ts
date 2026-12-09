/**
 * Push-Ziel eines eigenen Repos — Dienste mit Akteur (Web-Oberfläche; MCP
 * liest nur den Stand über RepoSummary). Rechte ausschließlich über
 * lib/access (requirePushTarget…): sehen ab VIEWER, „Jetzt übertragen“ ab
 * EDITOR, „Stand vom Ziel holen“ EDITOR über die Web-Sitzung, Einrichten/
 * Ändern/Entfernen/Erzwingen nur Verwalter über die Web-Sitzung (privat: nur
 * der Eigentümer). Das Token verlässt den Server nie; Adressen tragen nie
 * Zugangsdaten. AuditLog `repo.push_target.*` ohne Geheimnisse.
 */
import type { RepoPushTarget } from "@/lib/generated/prisma/client";
import { z } from "zod";

import {
  requirePushTargetConfig,
  requirePushTargetPull,
  requirePushTargetRun,
  requirePushTargetView,
  type Actor,
  type PushTargetAccess,
} from "@/lib/access";
import { audit } from "@/lib/audit";
import { sealSecret } from "@/lib/crypto/secret-box";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { publish } from "@/lib/realtime/events";

import { mirrorAllowsLocal, parseMirrorUrl } from "./mirror-url";
import {
  cancelPushMirror,
  forcePushToTarget,
  pullFromTarget,
  pushMirrorState,
  PUSH_TOKEN_PURPOSE,
  requestPushMirror,
  targetWebUrl,
  type PullOutcome,
  type PushJobState,
} from "./push-mirror";

// ---------------------------------------------------------------------------
// Eingaben
// ---------------------------------------------------------------------------

export const pushTargetInput = z.object({
  url: z.string().trim().min(1, "Ziel-URL fehlt.").max(2000, "Ziel-URL ist zu lang."),
  /** Leer = `x-access-token` (GitHub). GitLab/Gitea/Codeberg: eigener Benutzername. */
  username: z
    .string()
    .trim()
    .max(200, "Benutzername ist zu lang.")
    .refine((v) => !/[:\s\u0000-\u001f\u007f]/.test(v), "Benutzername ohne Doppelpunkt, Leer- oder Steuerzeichen.")
    .optional(),
  /** Leer bzw. fehlend = bisheriges Token behalten. */
  token: z.string().trim().max(4000, "Token ist zu lang.").optional(),
  /** Token entfernen (z. B. öffentliches Ziel ohne Anmeldung — selten). */
  removeToken: z.boolean().default(false),
  enabled: z.boolean().default(true),
});
export type PushTargetInput = z.input<typeof pushTargetInput>;

// ---------------------------------------------------------------------------
// Ausgaben
// ---------------------------------------------------------------------------

/** Stand des Push-Ziels für alle mit Leserecht — nie mit Token. */
export type PushTargetSummary = {
  /** https-Adresse ohne Zugangsdaten (gespeichert wird nie eine mit). */
  url: string;
  host: string;
  /** Web-Adresse des Ziel-Repos (ohne `.git`), nur bei https. */
  webUrl: string | null;
  enabled: boolean;
  status: RepoPushTarget["status"];
  branch: string | null;
  lastRunAt: Date | null;
  lastSuccessAt: Date | null;
  lastPushedCommit: string | null;
  lastRemoteCommit: string | null;
  lastError: string | null;
  sideBranch: string | null;
  divergenceNote: string | null;
  pullRequestUrl: string | null;
  actionUrl: string | null;
};

export type PushTargetView = PushTargetSummary & {
  username: string | null;
  hasToken: boolean;
  configuredBy: string | null;
  state: PushJobState;
};

export type PushTargetInfo = Omit<PushTargetAccess, "role"> & { target: PushTargetView | null };

export function pushTargetSummary(t: RepoPushTarget): PushTargetSummary {
  let host = "";
  let webUrl: string | null = null;
  try {
    const u = new URL(t.url);
    host = u.protocol === "file:" ? "lokal" : u.host;
    webUrl = targetWebUrl(u);
  } catch {
    // Gespeicherte Adressen sind geprüft; falls nicht, nur ohne Host anzeigen.
  }
  return {
    url: t.url,
    host,
    webUrl,
    enabled: t.enabled,
    status: t.status,
    branch: t.branch,
    lastRunAt: t.lastRunAt,
    lastSuccessAt: t.lastSuccessAt,
    lastPushedCommit: t.lastPushedCommit,
    lastRemoteCommit: t.lastRemoteCommit,
    lastError: t.lastError,
    sideBranch: t.status === "DIVERGED" ? t.sideBranch : null,
    divergenceNote: t.divergenceNote,
    pullRequestUrl: t.pullRequestUrl,
    actionUrl: t.actionUrl,
  };
}

type RepoRef = { id: string; projectId: string; topicId: string | null; kind: "HOSTED" | "MIRROR"; name: string };

async function loadRepo(repoId: string): Promise<RepoRef> {
  const r = await prisma.repo.findUnique({
    where: { id: z.string().min(1).max(100).parse(repoId) },
    select: { id: true, projectId: true, topicId: true, kind: true, name: true },
  });
  if (!r) throw new NotFoundError("Repo nicht gefunden.");
  return r;
}

function auditBase(r: RepoRef) {
  return { entityType: "Repo", entityId: r.id, projectId: r.projectId, topicId: r.topicId };
}

async function publishChange(r: RepoRef): Promise<void> {
  await publish("git.push-target", { repoId: r.id, projectId: r.projectId, topicId: r.topicId }).catch(() => undefined);
}

async function toView(t: RepoPushTarget): Promise<PushTargetView> {
  const by = t.configuredById ? await prisma.user.findUnique({ where: { id: t.configuredById }, select: { name: true, email: true } }) : null;
  return {
    ...pushTargetSummary(t),
    username: t.username,
    hasToken: Boolean(t.tokenEnc),
    configuredBy: by ? by.name || by.email : null,
    state: await pushMirrorState(t.repoId),
  };
}

// ---------------------------------------------------------------------------
// Dienste
// ---------------------------------------------------------------------------

/** Stand ansehen (VIEWER) samt dem, was der Akteur darf. */
export async function getPushTarget(actor: Actor, repoId: string): Promise<PushTargetInfo> {
  const repo = await loadRepo(repoId);
  const { role: _role, ...access } = await requirePushTargetView(actor, repo);
  const t = await prisma.repoPushTarget.findUnique({ where: { repoId: repo.id } });
  return { ...access, target: t ? await toView(t) : null };
}

/**
 * Einrichten oder ändern (Verwalter, Web). Neue Adresse → Stand beginnt von
 * vorn. Danach sofort ein Lauf (erster Push bzw. Prüfung), wenn eingeschaltet.
 */
export async function savePushTarget(actor: Actor, repoId: string, raw: PushTargetInput): Promise<PushTargetView> {
  const input = pushTargetInput.parse(raw);
  const repo = await loadRepo(repoId);
  await requirePushTargetConfig(actor, repo);
  const url = parseMirrorUrl(input.url, { allowLocal: mirrorAllowsLocal(), role: "target" }).toString();
  const username = input.username ? input.username : null;
  const existing = await prisma.repoPushTarget.findUnique({ where: { repoId: repo.id } });
  const tokenChanged = Boolean(input.token) || (input.removeToken && Boolean(existing?.tokenEnc));
  const tokenEnc = input.token ? sealSecret(input.token, PUSH_TOKEN_PURPOSE) : input.removeToken ? null : (existing?.tokenEnc ?? null);
  const urlChanged = !existing || existing.url !== url;
  // Neues Ziel: alter Stand (Commits, Nebenzweig, Pull Request) gilt dort nicht.
  const reset = urlChanged
    ? {
        status: "NEVER" as const,
        branch: null,
        lastRunAt: null,
        lastSuccessAt: null,
        lastPushedCommit: null,
        lastRemoteCommit: null,
        lastError: null,
        sideBranch: null,
        sideBranchCommit: null,
        divergenceNote: null,
        pullRequestUrl: null,
        actionUrl: null,
      }
    : {};
  const saved = await prisma.$transaction(async (tx) => {
    const row = existing
      ? await tx.repoPushTarget.update({ where: { id: existing.id }, data: { url, username, tokenEnc, enabled: input.enabled, configuredById: actor.userId, ...reset } })
      : await tx.repoPushTarget.create({ data: { repoId: repo.id, url, username, tokenEnc, enabled: input.enabled, configuredById: actor.userId } });
    await audit(
      {
        actor,
        action: existing ? "repo.push_target.update" : "repo.push_target.create",
        ...auditBase(repo),
        details: { url, usernameSet: Boolean(username), tokenChanged, hasToken: Boolean(tokenEnc), enabled: input.enabled, ...(existing ? { urlChanged } : {}) },
      },
      tx,
    );
    return row;
  });
  if (saved.enabled) await requestPushMirror(repo.id, { manual: true, delayMs: 0 });
  else await cancelPushMirror(repo.id);
  await publishChange(repo);
  return toView(saved);
}

/** Ziel entfernen (Verwalter, Web). Das Ziel-Repo bleibt unberührt. */
export async function removePushTarget(actor: Actor, repoId: string): Promise<void> {
  const repo = await loadRepo(repoId);
  await requirePushTargetConfig(actor, repo);
  const existing = await prisma.repoPushTarget.findUnique({ where: { repoId: repo.id } });
  if (!existing) throw new NotFoundError("Kein Push-Ziel eingerichtet.");
  await prisma.$transaction(async (tx) => {
    await tx.repoPushTarget.delete({ where: { id: existing.id } });
    await audit({ actor, action: "repo.push_target.delete", ...auditBase(repo), details: { url: existing.url } }, tx);
  });
  await cancelPushMirror(repo.id);
  await publishChange(repo);
}

/** „Jetzt übertragen“ (ab EDITOR): Lauf sofort einstellen bzw. vorziehen. */
export async function pushToTargetNow(actor: Actor, repoId: string): Promise<void> {
  const repo = await loadRepo(repoId);
  await requirePushTargetRun(actor, repo);
  const t = await prisma.repoPushTarget.findUnique({ where: { repoId: repo.id }, select: { enabled: true } });
  if (!t) throw new ValidationError("Für dieses Repo ist kein Push-Ziel eingerichtet.");
  if (!t.enabled) throw new ValidationError("Das Push-Ziel ist ausgeschaltet.");
  await requestPushMirror(repo.id, { manual: true, delayMs: 0 });
  await audit({ actor, action: "repo.push_target.trigger", ...auditBase(repo) });
  await publishChange(repo);
}

export const forcePushInput = z.object({ confirm: z.literal(true, { error: "Bitte das Überschreiben ausdrücklich bestätigen." }) });

/** „Brain-Stand erzwingen“ (Verwalter, Web, ausdrücklich bestätigt; Lease auf den zuletzt gesehenen Ziel-Stand). */
export async function forcePushToTargetNow(actor: Actor, repoId: string, raw: { confirm: boolean }): Promise<{ commit: string; previousRemote: string }> {
  forcePushInput.parse(raw);
  const repo = await loadRepo(repoId);
  await requirePushTargetConfig(actor, repo);
  const r = await forcePushToTarget(repo.id);
  await audit({ actor, action: "repo.push_target.force", ...auditBase(repo), details: { branch: r.branch, commit: r.commit, previousRemote: r.previousRemote } });
  return r;
}

/** „Stand vom Ziel holen“ (EDITOR, Web). Nie automatisches Mergen. */
export async function pullFromPushTarget(actor: Actor, repoId: string): Promise<PullOutcome> {
  const repo = await loadRepo(repoId);
  await requirePushTargetPull(actor, repo);
  const r = await pullFromTarget(repo.id);
  await audit({
    actor,
    action: "repo.push_target.pull",
    ...auditBase(repo),
    details: { result: r.result, branch: r.targetBranch, commit: r.commit, previous: r.previous },
  });
  return r;
}
