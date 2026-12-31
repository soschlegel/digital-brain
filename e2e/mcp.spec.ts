import { expect, request, test, type APIRequestContext } from "@playwright/test";

import { createProject, createTopic, loginAsAdmin, topicAccess, uid } from "./support/helpers";

type RpcResult = {
  result?: {
    tools?: Array<{ name: string }>;
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
    serverInfo?: { name: string; version: string };
    instructions?: string;
  };
  error?: { code: number; message: string };
};

let rpcId = 0;

/** Eine JSON-RPC-Anfrage an /api/mcp — ohne Sitzungs-Cookie, nur mit Key. */
async function rpc(api: APIRequestContext, key: string | null, method: string, params?: unknown) {
  const res = await api.post("/api/mcp", {
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
    },
    data: { jsonrpc: "2.0", id: ++rpcId, method, ...(params ? { params } : {}) },
  });
  return { status: res.status(), body: (await res.json()) as RpcResult };
}

async function callTool(api: APIRequestContext, key: string, name: string, args: Record<string, unknown>) {
  const { status, body } = await rpc(api, key, "tools/call", { name, arguments: args });
  expect(status).toBe(200);
  const text = (body.result?.content ?? []).map((c) => c.text ?? "").join("\n");
  return { text, data: body.result?.structuredContent ?? {}, isError: body.result?.isError === true };
}

test("MCP: Key anlegen, verbinden, Notiz per Werkzeug anlegen, in UI und Suche finden", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  const project = `E2E MCP ${uid()}`;
  const keyName = `KI ${uid()}`;
  await loginAsAdmin(page);
  await createProject(page, project);
  await createTopic(page, "Wissen");

  // Key in der Oberfläche anlegen
  await page.goto("/einstellungen/api-keys");
  await expect(page.getByTestId("mcp-connect")).toBeVisible();
  await expect(page.getByTestId("mcp-url")).toHaveText(`${baseURL}/api/mcp`);
  await expect(page.getByTestId("mcp-claude-code")).toContainText("claude mcp add --transport http --scope user digital-brain");
  await page.getByLabel("Name").fill(keyName);
  await (await topicAccess(page, project, "Wissen")).selectOption("WRITE");
  await page.getByRole("button", { name: "Key anlegen" }).click();
  const key = ((await page.getByTestId("new-api-key").textContent()) ?? "").trim();
  expect(key).toMatch(/^dbk_/);
  await expect(page.getByTestId("new-api-key-command")).toContainText(`--header "Authorization: Bearer ${key}"`);

  // Eigener Anfragekontext ohne Cookies
  const api = await request.newContext({ baseURL });
  try {
    expect((await rpc(api, null, "tools/list")).status).toBe(401);

    const init = await rpc(api, key, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "e2e", version: "1.0.0" },
    });
    expect(init.status).toBe(200);
    expect(init.body.result?.serverInfo?.name).toBe("digital-brain");
    expect(init.body.result?.serverInfo?.version).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    expect(init.body.result?.instructions).toContain("list_projects");

    const tools = (await rpc(api, key, "tools/list")).body.result?.tools?.map((t) => t.name) ?? [];
    expect(tools).toEqual(expect.arrayContaining(["list_projects", "search", "get_note", "create_note", "update_note", "create_diagram", "get_repo_file"]));

    const projects = await callTool(api, key, "list_projects", {});
    expect(projects.text).toContain(project);
    const p = (projects.data.projects as Array<{ id: string; name: string; topics: Array<{ slug: string }> }>).find((x) => x.name === project)!;
    expect(p.topics.map((t) => t.slug)).toEqual(["wissen"]);

    // Notiz per Werkzeug
    const title = `Bienenstock ${uid()}`;
    const created = await callTool(api, key, "create_note", {
      project: p.id,
      topic: "wissen",
      title,
      content: "Die Honigbienen im Garten schwärmen meistens im Mai aus. Dann den Imker anrufen.",
    });
    expect(created.isError).toBe(false);
    const url = created.data.url as string;
    expect(url).toMatch(new RegExp(`^${baseURL}/projekte/.+/topics/wissen/notizen/`));

    // Am Projekt selbst darf der Key nicht schreiben (Scope nur am Topic)
    const denied = await callTool(api, key, "create_note", { project: p.id, title: "nein", content: "x" });
    expect(denied.isError).toBe(true);
    expect(denied.text).toMatch(/NOT_FOUND|FORBIDDEN/);

    // Erscheint in der Oberfläche
    await page.goto(url);
    await expect(page.getByTestId("note-title")).toHaveText(title);
    await expect(page.getByText("Honigbienen im Garten")).toBeVisible();

    // … und nach der Indexierung (Worker) in der Suche über MCP
    await expect
      .poll(
        async () => {
          const hits = await callTool(api, key, "search", { query: "Wann schwärmen die Bienen?", project: p.id });
          return hits.text.includes(title);
        },
        { timeout: 120_000, intervals: [1000, 2000, 3000] },
      )
      .toBe(true);

    // Notiz per Werkzeug lesen: Inhalt in der Daten-Markierung
    const read = await callTool(api, key, "get_note", { note_id: created.data.id });
    expect(read.text).toMatch(/<<<DATA [0-9a-f]{8} source="note /);
    expect(read.text).toContain("version: 1 (current");
  } finally {
    await api.dispose();
  }
});

test("Transfer-Recht am Key: ohne Projekt anlegen, Liste zeigt es, über MCP lesen und ablegen", async ({ page, baseURL }) => {
  const keyName = `Transfer ${uid()}`;
  await loginAsAdmin(page);
  await page.goto("/einstellungen/api-keys");
  await page.getByLabel("Name").fill(keyName);
  await page.getByLabel("Transfer (persönliche Ablage)").selectOption("READ_SEND");
  await page.getByRole("button", { name: "Key anlegen" }).click();
  const key = ((await page.getByTestId("new-api-key").textContent()) ?? "").trim();
  expect(key).toMatch(/^dbk_/);
  await expect(page.getByTestId(`api-key-${keyName}`).getByTestId("api-key-transfer")).toHaveText("Transfer lesen und ablegen");

  // Etwas in den Transfer legen (Web-Sitzung)
  const secret = `Merkzettel ${uid()}`;
  const dropped = await page.request.post("/api/drops", { headers: { Origin: baseURL! }, data: { text: secret } });
  expect(dropped.ok()).toBe(true);

  const api = await request.newContext({ baseURL });
  try {
    const tools = (await rpc(api, key, "tools/list")).body.result?.tools?.map((t) => t.name) ?? [];
    expect(tools).toEqual(expect.arrayContaining(["list_transfer", "get_transfer_item", "send_to_devices"]));
    expect(tools).not.toContain("create_note");
    const list = await callTool(api, key, "list_transfer", { limit: 100 });
    expect(list.text).toContain(secret);
    const id = ((await dropped.json()) as { drop: { id: string } }).drop.id;
    expect((list.data as { items: Array<{ id: string }> }).items.map((i) => i.id)).toContain(id);
    const item = await callTool(api, key, "get_transfer_item", { id });
    expect(item.text).toContain(secret);
    expect(item.text).toContain("<<<DATA");
    const sent = await callTool(api, key, "send_to_devices", { text: `Antwort ${secret}` });
    expect(sent.isError).toBe(false);
  } finally {
    await api.dispose();
  }
  await page.goto("/transfer");
  await expect(page.getByTestId("drop-item").filter({ hasText: `Antwort ${secret}` })).toBeVisible();
});
