/**
 * Binärdateien per MCP, Weg „Upload-Ticket“: Key in der Oberfläche anlegen,
 * über die MCP-Schnittstelle eine Upload-Adresse holen (`request_file_upload`),
 * die Datei per HTTP-PUT direkt hochladen (wie `curl -T`) und in der
 * Oberfläche sehen — inklusive PDF-Betrachter. Die Adresse gilt genau einmal.
 */
import { expect, request, test, type APIRequestContext } from "@playwright/test";

import { makePdf } from "../tests/support/fixtures";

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

test("MCP: Upload-Adresse holen, PDF per PUT hochladen, Datei in der Oberfläche", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  const project = `E2E MCP-Binär ${uid()}`;
  await loginAsAdmin(page);
  await createProject(page, project);
  const projectUrl = page.url();

  const keyName = `Upload-KI ${uid()}`;
  await page.goto("/einstellungen/api-keys");
  await page.getByLabel("Name").fill(keyName);
  await page.getByLabel(`Zugriff auf Projekt ${project}`).selectOption("WRITE");
  await page.getByRole("button", { name: "Key anlegen" }).click();
  const key = ((await page.getByTestId("new-api-key").textContent()) ?? "").trim();
  expect(key).toMatch(/^dbk_/);

  const api = await request.newContext({ baseURL });
  try {
    const tools = (await rpc(api, key, "tools/list")).result?.tools?.map((t) => t.name) ?? [];
    expect(tools).toContain("request_file_upload");

    const projects = await callTool(api, key, "list_projects", {});
    const p = (projects.data.projects as Array<{ id: string; name: string }>).find((x) => x.name === project)!;

    const ticket = await callTool(api, key, "request_file_upload", { project: p.id, folder: "Verträge", name: "angebot.pdf" });
    expect(ticket.isError).toBe(false);
    const uploadUrl = ticket.data.uploadUrl as string;
    expect(ticket.data.method).toBe("PUT");
    expect(ticket.data.command).toBe(`curl -T "<local-file>" "${uploadUrl}"`);
    const path = new URL(uploadUrl, baseURL).pathname;
    expect(path).toMatch(/^\/api\/mcp\/upload\/[A-Za-z0-9_-]{43}$/);

    // Hochladen wie `curl -T`: ohne Cookie, ohne Bearer, Rumpf = Datei.
    const pdf = makePdf([["Angebot für die Gartenmauer."]]);
    const anonymous = await request.newContext({ baseURL });
    try {
      const up = await anonymous.put(path, { data: pdf, headers: { "Content-Type": "application/octet-stream" } });
      expect(up.status()).toBe(201);
      const file = (await up.json()) as { id: string; name: string; folder: string; size: number; version: number; mimeType: string; url: string };
      expect(file).toMatchObject({ name: "angebot.pdf", folder: "Verträge", size: pdf.length, version: 1, mimeType: "application/pdf" });

      // Zweites Mal: dieselbe Adresse gilt nicht mehr.
      const again = await anonymous.put(path, { data: pdf });
      expect(again.status()).toBe(404);

      // In der Oberfläche: im Ordner, mit PDF-Betrachter.
      await page.goto(`${projectUrl}/dateien?ordner=${encodeURIComponent("Verträge")}`);
      await expect(page.getByTestId("file-row-angebot.pdf")).toBeVisible();
      await page.getByTestId("file-row-angebot.pdf").getByRole("link").click();
      await expect(page.getByTestId("file-title")).toHaveText("angebot.pdf");
      await expect(page.getByTestId("file-preview-pdf")).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
      expect(page.url()).toContain(`/dateien/${file.id}`);

      // Neue Version über ein zweites Ticket.
      const v2 = await callTool(api, key, "request_file_upload", { file_id: file.id, base_version: 1 });
      expect(v2.isError).toBe(false);
      const v2Path = new URL(v2.data.uploadUrl as string, baseURL).pathname;
      const up2 = await anonymous.put(v2Path, { data: makePdf([["Zweite Fassung."]]) });
      expect(up2.status()).toBe(200);
      expect(((await up2.json()) as { version: number }).version).toBe(2);
      await page.reload();
      await expect(page.getByTestId("file-versions").locator("li")).toHaveCount(2);
    } finally {
      await anonymous.dispose();
    }
  } finally {
    await api.dispose();
  }
});
