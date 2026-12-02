/**
 * Ziele der Sicherung: GitHub-API und Git-Adresse.
 *
 * Produktion: fest https://api.github.com und https://github.com/<besitzer>/<name>.git
 * — kein anderer Host ist einstellbar.
 *
 * Ausnahme NUR für die E2E-Tests (scripts/e2e.mjs), wie beim Google-Kalender
 * und beim Git-Spiegel: Mit einer Datenbank, deren Name auf `_e2e`/`_test`
 * endet, wirken
 *  - `GITHUB_BACKUP_TEST_API_URL=http://127.0.0.1:<port>` (Schein-API,
 *    scripts/github-fake.mjs) und
 *  - `GITHUB_BACKUP_TEST_GIT_ROOT=<absoluter Ordner>` (lokale Bare-Repos
 *    `<ordner>/<besitzer>/<name>.git` statt github.com).
 * Im Produktivstack heißt die Datenbank anders — ohne Wirkung. Vitest ersetzt
 * API und Git-Ziel direkt über die Optionen von runGithubBackup.
 */
import path from "node:path";
import { pathToFileURL } from "node:url";

import { isTestDatabase } from "@/lib/auth/dev-login";

import { GITHUB_API, repoGitUrl, type GithubRepoRef } from "./repo";

export type GitRemote = {
  url: string;
  /** Für GIT_ALLOW_PROTOCOL: Produktion nur https. */
  protocol: "https" | "file";
};

export type BackupEndpoints = {
  apiBase: string;
  remote: (ref: GithubRepoRef) => GitRemote;
  /** Gegen Schein-Ziele (nur Tests). */
  test: boolean;
};

export function testApiBase(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.GITHUB_BACKUP_TEST_API_URL?.trim();
  if (!raw || !isTestDatabase(env.DATABASE_URL)) return null;
  return /^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(raw) ? raw : null;
}

export function testGitRoot(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.GITHUB_BACKUP_TEST_GIT_ROOT?.trim();
  if (!raw || !isTestDatabase(env.DATABASE_URL) || !path.isAbsolute(raw)) return null;
  return raw;
}

/** Lokales Bare-Repo als Ersatz für github.com (Besitzer und Name sind streng geprüft). */
export function localRemote(root: string, ref: GithubRepoRef): GitRemote {
  return { url: pathToFileURL(path.join(root, ref.owner, `${ref.name}.git`)).toString(), protocol: "file" };
}

export function backupEndpoints(env: NodeJS.ProcessEnv = process.env): BackupEndpoints {
  const api = testApiBase(env);
  const root = testGitRoot(env);
  return {
    apiBase: api ?? GITHUB_API,
    remote: root ? (ref) => localRemote(root, ref) : (ref) => ({ url: repoGitUrl(ref), protocol: "https" }),
    test: Boolean(api || root),
  };
}
