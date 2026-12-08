/**
 * Repos per MCP beschreibbar (Regel 5b): Key mit Schalter „Darf in Repos
 * schreiben“ in der Oberfläche anlegen, über die MCP-Schnittstelle in ein
 * eigenes Repo committen, Datei im Repo-Browser und Hinweis „über API-Key“
 * im Verlauf sehen. Ohne Schalter fehlt das Werkzeug.
 */
import { expect, request, test, type APIRequestContext } from "@playwright/test";

import { createProject, loginAsAdmin, uid } from "./support/helpers";

type RpcResult = {
  result?: {
    tools?: Array<{ name: string }>;
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
};

let rpcId = 0;

async function rpc(api: APIRequestContext, key: string, method: string, params?: unknown) {
  const res = await api.post("/api/mcp", {
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
      Authorization: `Bearer ${key}`,
    },
    data: { jsonrpc: "2.0", id: ++rpcId, method, ...(params ? { params } : {}) },
  });
  expect(res.status()).toBe(200);
  return (await res.json()) as RpcResult;
}

async function callTool(api: APIRequestContext, key: string, name: string, args: Record<string, unknown>) {
  const body = await rpc(api, key, "tools/call", { name, arguments: args });
  const text = (body.result?.content ?? []).map((c) => c.text ?? "").join("\n");
  return { text, data: body.result?.structuredContent ?? {}, isError: body.result?.isError === true };
}

async function toolNames(api: APIRequestContext, key: string): Promise<string[]> {
  return (await rpc(api, key, "tools/list")).result?.tools?.map((t) => t.name) ?? [];
}

test("MCP: Key mit Repo-Schalter committet Dateien, Ergebnis im Repo-Browser", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  const project = `E2E MCP-Repo ${uid()}`;
  await loginAsAdmin(page);
  await createProject(page, project);
  const projectUrl = page.url();

  // Leeres eigenes Repo in der Oberfläche
  await page.goto(`${projectUrl}/repos`);
  await page.getByLabel("Name", { exact: true }).fill("Generator");
  await page.getByRole("button", { name: "Repo anlegen" }).click();
  await expect(page.getByTestId("repo-title")).toHaveText("Generator");
  const repoUrl = page.url();

  // Key OHNE Schalter: Werkzeug fehlt
  await page.goto("/einstellungen/api-keys");
  await page.getByLabel("Name").fill(`Ohne ${uid()}`);
  await page.getByLabel(`Zugriff auf Projekt ${project}`).selectOption("WRITE");
  await page.getByRole("button", { name: "Key anlegen" }).click();
  const plainKey = ((await page.getByTestId("new-api-key").textContent()) ?? "").trim();

  // Key MIT Schalter
  const keyName = `Repo-KI ${uid()}`;
  await page.goto("/einstellungen/api-keys");
  await page.getByLabel("Name").fill(keyName);
  await page.getByLabel(`Zugriff auf Projekt ${project}`).selectOption("WRITE");
  await page.getByLabel("Darf in Repos schreiben (Commits)").check();
  await page.getByRole("button", { name: "Key anlegen" }).click();
  const key = ((await page.getByTestId("new-api-key").textContent()) ?? "").trim();
  expect(key).toMatch(/^dbk_/);
  await page.reload();
  await expect(page.getByTestId(`api-key-${keyName}`).getByTestId("api-key-repo-write")).toHaveText("Darf in Repos schreiben (Commits)");

  const api = await request.newContext({ baseURL });
  try {
    expect(await toolNames(api, plainKey)).not.toContain("commit_repo_files");
    expect(await toolNames(api, key)).toContain("commit_repo_files");

    const projects = await callTool(api, key, "list_projects", {});
    const p = (projects.data.projects as Array<{ id: string; name: string }>).find((x) => x.name === project)!;
    const repos = await callTool(api, key, "list_repos", { project: p.id });
    const repo = (repos.data.repos as Array<{ id: string; name: string }>).find((r) => r.name === "Generator")!;

    // Erster Commit im leeren Repo
    const first = await callTool(api, key, "commit_repo_files", {
      repo_id: repo.id,
      message: "Grundgerüst vom Assistenten",
      files: [
        { path: "README.md", content: "# Generator\n\nVom Assistenten angelegt.\n" },
        { path: "src/server.ts", content: "export const port = 8080;\n" },
      ],
    });
    expect(first.isError).toBe(false);
    const commit = first.data.commit as string;

    // Zweiter Commit mit base_commit; veralteter Stand → Konflikt
    const second = await callTool(api, key, "commit_repo_files", {
      repo_id: repo.id,
      base_commit: commit,
      message: "Port ändern",
      files: [{ path: "src/server.ts", content: "export const port = 9090;\n" }],
    });
    expect(second.isError).toBe(false);
    const stale = await callTool(api, key, "commit_repo_files", {
      repo_id: repo.id,
      base_commit: commit,
      message: "veraltet",
      files: [{ path: "README.md", content: "x" }],
    });
    expect(stale.text).toContain("[CONFLICT]");

    // Im Repo-Browser: README, Datei mit neuem Inhalt, Verlauf mit Hinweis auf den Key
    await page.goto(repoUrl);
    await expect(page.getByTestId("readme")).toContainText("Vom Assistenten angelegt.");
    await expect(page.getByTestId("tree")).toContainText("src/");
    await page.getByTestId("tree").getByRole("link", { name: "src/" }).click();
    await page.getByTestId("tree").getByRole("link", { name: "server.ts" }).click();
    await expect(page.getByTestId("code-view")).toContainText("9090");
    await page.goto(`${repoUrl}/verlauf`);
    const rows = page.getByTestId("commit-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("Port ändern");
    await expect(rows.first().getByTestId("commit-via-key")).toContainText(keyName);
  } finally {
    await api.dispose();
  }
});
