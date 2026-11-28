import path from "node:path";

import { dataPath } from "@/lib/data-dir";

import { isRepoId } from "./validate";

/**
 * Bare-Repo eines Repos: `DATA_DIR/repos/<id>.git`. Der Pfad entsteht
 * ausschließlich aus der Datenbank-Id (cuid, geprüft) — nie aus Namen,
 * Slugs oder anderen Nutzereingaben.
 */
export function repoGitDir(repoId: string): string {
  if (!isRepoId(repoId)) throw new Error("Ungültige Repo-Id.");
  return path.join(dataPath("repos"), `${repoId}.git`);
}

/** Wurzel für `git http-backend` (GIT_PROJECT_ROOT). */
export function reposRoot(): string {
  return dataPath("repos");
}
