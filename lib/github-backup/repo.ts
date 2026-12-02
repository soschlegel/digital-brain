/**
 * Sicherung nach GitHub — reine Prüfungen und Benennungen (ohne Datenbank,
 * ohne Netz), vollständig in tests/github-backup/pure.test.ts geprüft.
 * Beschreibung: docs/komponenten/github-sicherung.md.
 */
import { z } from "zod";

import { redactSecrets } from "@/lib/git/mirror-url";
import { isValidRefName } from "@/lib/git/validate";

/** Fester Host: vorerst nur github.com (die Privat-Prüfung braucht die GitHub-API). */
export const GITHUB_WEB = "https://github.com";
export const GITHUB_API = "https://api.github.com";

/** GitHub lehnt Dateien über 100 MiB ab; mit Abstand darunter bleiben. */
export const GITHUB_MAX_FILE_BYTES = 100 * 1000 * 1000;
/** GitHub nimmt höchstens 2 GB je Push an; der erste Lauf überträgt alles. */
export const BACKUP_MAX_BYTES = 2 * 1000 * 1000 * 1000;
/** Zahl der Einträge wie beim Export. */
export const BACKUP_MAX_ENTRIES = 100_000;
/** So viele ausgelassene Pfade merkt sich das Ziel für die Anzeige. */
export const SKIPPED_KEEP = 50;
/** Datei im Repo, die ausgelassene Dateien nennt (oberste Ebene, kollidiert nie mit Plan-Namen). */
export const SKIPPED_LIST_PATH = "ausgelassene-dateien.md";

export type GithubRepoRef = { owner: string; name: string };

// Benutzer-/Organisationsnamen: Buchstaben, Ziffern, einzelne Bindestriche,
// nicht am Rand, höchstens 39 Zeichen (Regel von GitHub).
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
// Repo-Namen: Buchstaben, Ziffern, „.“, „_“, „-“, höchstens 100 Zeichen.
const NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;

const INVALID = "Bitte das Repo als „besitzer/name“ oder als https://github.com/besitzer/name angeben.";

/**
 * Repo-Angabe streng prüfen: `besitzer/name` oder
 * `https://github.com/besitzer/name` (optional mit `.git` bzw. „/“ am Ende).
 * Kein anderer Host, kein anderes Schema, keine Zugangsdaten, keine
 * Parameter, keine weiteren Pfadteile. Wirft ValidationError-taugliche
 * Fehler über zod (siehe githubRepoInput).
 */
export function parseGithubRepo(raw: string): GithubRepoRef | null {
  const text = raw.trim();
  if (!text || text.length > 300) return null;
  let path: string;
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) {
    let url: URL;
    try {
      url = new URL(text);
    } catch {
      return null;
    }
    if (url.protocol !== "https:" || url.hostname !== "github.com" || url.port !== "") return null;
    if (url.username || url.password || url.search || url.hash) return null;
    path = url.pathname.replace(/^\//, "");
  } else {
    if (text.startsWith("/") || text.includes("\\") || text.includes("?") || text.includes("#") || text.includes("@") || text.includes(":")) return null;
    path = text;
  }
  path = path.replace(/\/$/, "");
  const parts = path.split("/");
  if (parts.length !== 2) return null;
  const owner = parts[0];
  let name = parts[1];
  if (name.toLowerCase().endsWith(".git")) name = name.slice(0, -4);
  if (!OWNER_RE.test(owner) || !NAME_RE.test(name)) return null;
  if (name === "." || name === ".." || name.toLowerCase().endsWith(".git")) return null;
  return { owner, name };
}

export function repoLabel(ref: GithubRepoRef): string {
  return `${ref.owner}/${ref.name}`;
}

/** Adresse des Repos auf github.com (Anzeige, Link). */
export function repoWebUrl(ref: GithubRepoRef): string {
  return `${GITHUB_WEB}/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.name)}`;
}

/** Git-Adresse des Repos — ohne Zugangsdaten (das Token geht nur als Kopfzeile an git). */
export function repoGitUrl(ref: GithubRepoRef): string {
  return `${repoWebUrl(ref)}.git`;
}

export const githubRepoInput = z
  .string()
  .max(300)
  .transform((v, ctx) => {
    const ref = parseGithubRepo(v);
    if (!ref) {
      ctx.addIssue({ code: "custom", message: INVALID });
      return z.NEVER;
    }
    return ref;
  });

export const githubBranchInput = z
  .string()
  .trim()
  .max(200)
  .transform((v) => v || "main")
  .refine((v) => isValidRefName(v), "Ungültiger Branch-Name.");

/** Token: ohne Leerraum und Steuerzeichen, sonst frei (fein abgestufte und klassische Tokens). */
export const githubTokenInput = z
  .string()
  .trim()
  .min(20, "Das Token ist zu kurz.")
  .max(400, "Das Token ist zu lang.")
  .refine((v) => !/[\s\u0000-\u001f\u007f]/.test(v), "Das Token darf keine Leerzeichen enthalten.");

export const githubBackupInput = z.object({
  repo: githubRepoInput,
  branch: githubBranchInput,
  /** Leer = unverändert (nur beim Ändern eines vorhandenen Ziels). */
  token: z.union([z.literal(""), githubTokenInput]),
});
export type GithubBackupInput = z.input<typeof githubBackupInput>;

/** Ein Ziel je Ort. */
export function backupPlaceKey(place: { projectId: string; topicId?: string | null }): string {
  return place.topicId ? `topic:${place.topicId}` : `project:${place.projectId}`;
}

export function backupDedupeKey(targetId: string): string {
  return `github-backup:${targetId}`;
}

/** Ziel-Ids sind cuids (Pfad des Arbeitsverzeichnisses entsteht nur daraus). */
export function isBackupTargetId(id: string): boolean {
  return /^c[a-z0-9]{20,40}$/.test(id);
}

const berlin = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "short" });

export function commitMessage(now: Date): string {
  return `Sicherung aus Digital Brain, ${berlin.format(now)}\n`;
}

/** Fester, neutraler Autor der Sicherungs-Commits (keine Namen oder Adressen von Nutzern). */
export const BACKUP_AUTHOR = { name: "Digital Brain", email: "sicherung@digital-brain.invalid" } as const;

/**
 * Fehlertexte von Geheimnissen befreien: das Token selbst, seine
 * Basic-Form (x-access-token:token, base64), Authorization-Kopfzeilen und
 * Zugangsdaten in URLs.
 */
export function redactToken(text: string, token: string | null): string {
  if (!token) return redactSecrets(text, []);
  const pair = `x-access-token:${token}`;
  const basic = Buffer.from(pair, "utf8").toString("base64");
  return redactSecrets(text, [token, pair, basic]);
}

/** Kopfzeile für git (http.extraHeader) — nur per Umgebung an EINEN Aufruf. */
export function gitAuthHeader(token: string): string {
  return `Authorization: Basic ${Buffer.from(`x-access-token:${token}`, "utf8").toString("base64")}`;
}
