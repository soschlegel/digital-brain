/**
 * Verwaiste Bare-Repos aufräumen: Werden ein Projekt oder Topic gelöscht,
 * entfernt die Datenbank die Repo-Zeilen per Kaskade — die Verzeichnisse
 * unter DATA_DIR/repos bleiben zunächst liegen (die Projektdienste kennen
 * das Dateisystem nicht). Diese Funktion löscht `<id>.git`-Verzeichnisse
 * ohne Repo-Zeile, die älter als `minAgeMs` sind (Schutz vor Rennen mit
 * gerade angelegten Repos). Aufgerufen vom Aufräumlauf
 * (lib/maintenance/cleanup.ts), der vorher prüft, dass DATA_DIR zu dieser
 * Datenbank gehört.
 */
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/prisma";

import { reposRoot } from "./paths";
import { removeRepoDir } from "./repo-git";
import { isRepoId } from "./validate";

export async function removeOrphanRepoDirs(opts: { minAgeMs?: number; now?: number } = {}): Promise<string[]> {
  const root = reposRoot();
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return [];
  }
  const ids = names.filter((n) => n.endsWith(".git") && isRepoId(n.slice(0, -4))).map((n) => n.slice(0, -4));
  if (ids.length === 0) return [];
  const existing = new Set((await prisma.repo.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((r) => r.id));
  const minAge = opts.minAgeMs ?? 10 * 60_000;
  const now = opts.now ?? Date.now();
  const removed: string[] = [];
  for (const id of ids) {
    if (existing.has(id)) continue;
    const dir = path.join(root, `${id}.git`);
    const s = await stat(dir).catch(() => null);
    if (!s?.isDirectory() || now - s.mtimeMs < minAge) continue;
    await removeRepoDir(dir).catch(() => undefined);
    removed.push(id);
  }
  return removed;
}
