/**
 * Pull Request bei GitHub für den Push-Spiegel (lib/git/push-mirror.ts):
 * Weicht das Ziel ab, liegt der Brain-Stand auf dem Nebenzweig
 * `brain/<branch>`; hier wird — nur wenn das Ziel auf github.com liegt — ein
 * Pull Request `brain/<branch>` → `<branch>` angelegt oder ein offener
 * wiederverwendet.
 *
 * - Fester Host api.github.com; Tests ersetzen Basis und `fetch` über die
 *   Optionen (kein Netzverkehr, keine Umgebungsvariable).
 * - Das Token geht nur als Authorization-Kopfzeile an genau diese Anfragen,
 *   keine Weiterleitungen, Zeitlimit.
 * - Fehlt dem Token das Recht (403/404) oder ist GitHub nicht erreichbar,
 *   ist das KEIN Fehler des Laufs: Ergebnis `denied` mit Grund — die
 *   Oberfläche bietet dann den Link zum Selbst-Anlegen.
 * - Titel und Text nennen nur Repo-Name und Commit-Kürzel, keine Inhalte.
 */
import { z } from "zod";

import { redactSecrets } from "./mirror-url";

export type GithubRepoRef = { owner: string; name: string };
export type GithubFetch = (url: string, init: RequestInit) => Promise<Response>;

export type GithubPrOptions = {
  /** Basis der API (Standard https://api.github.com). */
  apiBase?: string;
  fetchFn?: GithubFetch;
  timeoutMs?: number;
};

export type PullRequestResult = { kind: "created" | "existing"; url: string; number: number } | { kind: "denied"; reason: string };

const prItem = z.object({ html_url: z.string().max(2000).regex(/^https:\/\//), number: z.number().int().positive() });

/** Titel und Text des Pull Requests — nur Repo-Name und Commit-Kürzel. */
export function pullRequestText(repoName: string, commit: string, side: string, base: string): { title: string; body: string } {
  const short = commit.slice(0, 7);
  const name = repoName.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 100);
  return {
    title: `Stand aus dem Digital Brain übernehmen (${name}, ${short})`,
    body:
      `Der Branch \`${base}\` weicht vom Stand im Digital Brain ab; das Brain hat deshalb nichts überschrieben.\n\n` +
      `Der Brain-Stand (Commit ${short}) liegt im Branch \`${side}\`. Dieser Pull Request führt ihn in \`${base}\` zusammen.\n\n` +
      `Danach überträgt das Brain wieder direkt. Angelegt vom Digital Brain.`,
  };
}

/**
 * Offenen Pull Request `head` → `base` suchen, sonst anlegen. Wirft nie —
 * Fehler werden zu `denied` mit verständlichem Grund (ohne Token).
 */
export async function ensurePullRequest(
  ref: GithubRepoRef,
  token: string,
  req: { head: string; base: string; title: string; body: string },
  opts: GithubPrOptions = {},
): Promise<PullRequestResult> {
  const base = (opts.apiBase ?? "https://api.github.com").replace(/\/+$/, "");
  const fetchFn = opts.fetchFn ?? fetch;
  const repoPath = `${base}/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.name)}/pulls`;
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "digital-brain-push-mirror",
  };
  const call = async (url: string, init: RequestInit): Promise<Response | string> => {
    try {
      return await fetchFn(url, { ...init, redirect: "manual", credentials: "omit", headers, signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000) });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return `GitHub ist nicht erreichbar (${redactSecrets(detail, [token]).slice(0, 200)}).`;
    }
  };
  const deniedFor = (status: number): string =>
    status === 401
      ? "GitHub lehnt das Token ab (ungültig oder abgelaufen)."
      : status === 403 || status === 404
        ? "Das Token darf keine Pull Requests anlegen (Recht „Pull requests: Read and write“ fehlt)."
        : `GitHub antwortet mit Status ${status}.`;

  // 1. Offenen Pull Request wiederverwenden.
  const query = new URLSearchParams({ state: "open", head: `${ref.owner}:${req.head}`, base: req.base, per_page: "5" });
  const listed = await call(`${repoPath}?${query.toString()}`, { method: "GET" });
  if (typeof listed === "string") return { kind: "denied", reason: listed };
  if (!listed.ok) return { kind: "denied", reason: deniedFor(listed.status) };
  try {
    const items = z.array(prItem).parse(await listed.json());
    if (items.length > 0) return { kind: "existing", url: items[0].html_url, number: items[0].number };
  } catch {
    return { kind: "denied", reason: "Unerwartete Antwort von GitHub." };
  }

  // 2. Neu anlegen.
  const created = await call(repoPath, {
    method: "POST",
    body: JSON.stringify({ title: req.title, head: req.head, base: req.base, body: req.body, maintainer_can_modify: false }),
  });
  if (typeof created === "string") return { kind: "denied", reason: created };
  if (created.status === 422) return { kind: "denied", reason: "GitHub nimmt den Pull Request nicht an (z. B. schon vorhanden oder keine Unterschiede)." };
  if (!created.ok) return { kind: "denied", reason: deniedFor(created.status) };
  try {
    const item = prItem.parse(await created.json());
    return { kind: "created", url: item.html_url, number: item.number };
  } catch {
    return { kind: "denied", reason: "Unerwartete Antwort von GitHub." };
  }
}
