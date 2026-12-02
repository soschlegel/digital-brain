/**
 * Prüfung des Sicherungsziels über die GitHub-API — vor dem Einrichten und
 * vor JEDEM Push: Gibt es das Repo, ist es privat, darf das Token schreiben?
 *
 * - Fester Host api.github.com (Test-Ausnahme nur mit *_e2e/*_test-Datenbank,
 *   siehe config.ts), Zeitlimit, keine Weiterleitungen (ein umbenanntes Repo
 *   antwortet mit 301 — dann soll die neue Adresse bewusst eingetragen werden),
 *   keine Cookies, keine Proxy-Variablen (Node-`fetch` nutzt keine).
 * - Das Token geht nur als Authorization-Kopfzeile an genau diese Anfrage;
 *   Meldungen nennen es nie (redactToken).
 * - Der HTTP-Aufruf ist als `GithubFetch` gekapselt, damit Tests ihn
 *   ersetzen können — ohne Netzverkehr.
 */
import { z } from "zod";

import { ValidationError } from "@/lib/errors";

import { redactToken, repoLabel, type GithubRepoRef } from "./repo";

export type GithubFetch = (url: string, init: RequestInit) => Promise<Response>;

export type RepoCheckOptions = {
  /** Basis der API (Standard https://api.github.com). */
  apiBase?: string;
  fetchFn?: GithubFetch;
  timeoutMs?: number;
};

const repoResponse = z.object({
  full_name: z.string().max(300).optional(),
  private: z.boolean(),
  archived: z.boolean().optional(),
  default_branch: z.string().max(300).optional(),
  permissions: z.object({ push: z.boolean().optional(), admin: z.boolean().optional() }).partial().optional(),
});

export type RepoCheck = { defaultBranch: string | null };

/** Fehler der Prüfung: verständliche Meldung, nie mit Token. */
export class GithubCheckError extends ValidationError {}

/**
 * Prüft das Repo. Liefert den Standard-Branch des Repos; wirft
 * GithubCheckError mit verständlicher Meldung, wenn das Ziel nicht taugt
 * (fehlt, öffentlich, archiviert, kein Schreibrecht, Token ungültig, GitHub
 * nicht erreichbar).
 */
export async function checkGithubRepo(ref: GithubRepoRef, token: string, opts: RepoCheckOptions = {}): Promise<RepoCheck> {
  const base = (opts.apiBase ?? "https://api.github.com").replace(/\/+$/, "");
  const url = `${base}/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.name)}`;
  const fetchFn = opts.fetchFn ?? fetch;
  const label = repoLabel(ref);
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: "GET",
      redirect: "manual",
      credentials: "omit",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "digital-brain-backup",
      },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new GithubCheckError(`GitHub ist nicht erreichbar (${redactToken(detail, token).slice(0, 200)}).`);
  }
  if (res.status === 401) throw new GithubCheckError("GitHub lehnt das Token ab (ungültig oder abgelaufen).");
  if (res.status === 404) throw new GithubCheckError(`Repo ${label} nicht gefunden — oder das Token hat keinen Zugriff darauf.`);
  if (res.status === 301 || res.status === 302 || res.status === 307 || res.status === 308) {
    throw new GithubCheckError(`Repo ${label} wurde umbenannt oder verschoben — bitte die neue Adresse eintragen.`);
  }
  if (res.status === 403 || res.status === 429) throw new GithubCheckError("GitHub verweigert die Anfrage (Rechte des Tokens oder Anfragegrenze) — später erneut versuchen.");
  if (!res.ok) throw new GithubCheckError(`GitHub antwortet mit Status ${res.status}.`);
  let body: z.infer<typeof repoResponse>;
  try {
    body = repoResponse.parse(await res.json());
  } catch {
    throw new GithubCheckError("Unerwartete Antwort von GitHub.");
  }
  // Kernschutz: nie in ein öffentliches Repo.
  if (body.private !== true) throw new GithubCheckError(`Ziel ist öffentlich: ${label} — gesichert wird nur in private Repos.`);
  if (body.archived) throw new GithubCheckError(`Repo ${label} ist archiviert und nimmt nichts an.`);
  if (body.permissions?.push !== true && body.permissions?.admin !== true) {
    throw new GithubCheckError(`Das Token darf in ${label} nicht schreiben — es braucht „Contents: Read and write“.`);
  }
  return { defaultBranch: body.default_branch ?? null };
}
