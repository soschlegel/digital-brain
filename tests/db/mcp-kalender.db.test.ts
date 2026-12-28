/**
 * MCP-Werkzeuge der Aufgaben und Termine über den echten Handler: Lese-Key
 * sieht nur sein Topic und bekommt keine Schreibwerkzeuge, Schreib-Key legt
 * an und hakt ab, Daten-Markierung, get_note mit erkannten Terminen,
 * Kalender-Link — und kein Werkzeug, das selbst in einen Kalender schreibt.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { beforeEach, describe, expect, it } from "vitest";

import { createApiKey } from "@/lib/auth/api-keys";
import { createNote, getNote } from "@/lib/content/notes";
import { prisma } from "@/lib/prisma";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const URL_MCP = "http://localhost:3460/api/mcp";

async function connect(secret: string): Promise<Client> {
  const client = new Client({ name: "vitest", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(URL_MCP), {
    fetch: (input, init) => handleMcpPost(new Request(input, init)),
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  });
  await client.connect(transport);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
  return { ...res, text: res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n") };
}

describe.skipIf(!hasTestDb)("MCP: Aufgaben und Termine", () => {
  beforeEach(() => resetMcpLimits());

  it("Lesen, Anlegen, Abhaken, Termine und Kalender-Link", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id, ["a", "b"]);
    const [a, b] = project.topics;
    const noteA = await createNote(actor, { projectId: project.id, topicId: a.id, title: "Liste", content: "- [ ] Milch kaufen bis morgen\n\nin 3 Tagen Elternabend" });
    await createNote(actor, { projectId: project.id, topicId: b.id, title: "Fremd", content: "- [ ] geheim" });

    const read = await connect((await createApiKey(actor, { name: "r", expiresAt: null, scopes: [{ topicId: a.id, access: "READ" }] })).secret);
    const names = (await read.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["list_tasks", "list_date_suggestions", "calendar_link"]));
    expect(names).not.toContain("create_task");
    expect(names).not.toContain("set_task_done");
    // Kein Werkzeug schreibt selbst in einen Kalender.
    expect(names.filter((n) => /calendar|kalender|event/.test(n))).toEqual(["calendar_link"]);

    const listed = await call(read, "list_tasks", {});
    expect(listed.text).toContain("Milch kaufen bis morgen");
    expect(listed.text).not.toContain("geheim");
    // „bis morgen“ ohne @ ist nur ein Vorschlag.
    expect(listed.text).toContain('from "bis morgen" — not a due date]');
    expect((listed.structuredContent as { tasks: unknown[] }).tasks[0]).toMatchObject({ due: null, dueSuggestion: { text: "bis morgen" } });
    expect((await call(read, "list_tasks", { due_until: "2099-12-31" })).text).toBe("No tasks found.");
    expect(listed.text).toMatch(/<<<DATA [0-9a-f]+ source="tasks">>>/);

    const note = await call(read, "get_note", { note_id: noteA.id });
    expect(note.text).toContain("recognized dates");
    expect(note.text).toContain("Elternabend");

    const sugg = await call(read, "list_date_suggestions", { note_id: noteA.id });
    const keys = (sugg.structuredContent as { suggestions: Array<{ key: string; title: string }> }).suggestions;
    const eltern = keys.find((k) => k.title === "Elternabend")!;
    const link = await call(read, "calendar_link", { note_id: noteA.id, key: eltern.key });
    const url = new URL((link.structuredContent as { url: string }).url);
    expect(url.hostname).toBe("calendar.google.com");
    expect(url.searchParams.get("text")).toBe("Elternabend");
    expect(url.searchParams.get("details")).toContain(`/notizen/${noteA.id}`);
    const manual = await call(read, "calendar_link", { title: "Arzt", date: "2030-05-02", time: "09:30", duration_minutes: 30 });
    expect(new URL((manual.structuredContent as { url: string }).url).searchParams.get("dates")).toBe("20300502T093000/20300502T100000");
    expect(await prisma.calendarEntry.count({ where: { noteId: noteA.id } })).toBe(0);

    const write = await connect((await createApiKey(actor, { name: "w", expiresAt: null, scopes: [{ topicId: a.id, access: "WRITE" }] })).secret);
    const created = await call(write, "create_task", { project: project.slug, topic: a.slug, text: "Kuchen backen am Samstag" });
    expect(created.isError).toBeFalsy();
    const taskId = (created.structuredContent as { id: string }).id;
    const done = await call(write, "set_task_done", { task_id: taskId, done: true });
    expect(done.text).toContain("now done");
    const collection = await prisma.note.findFirstOrThrow({ where: { topicId: a.id, title: "Aufgaben" } });
    expect((await getNote(actor, collection.id)).content).toBe("- [x] Kuchen backen am Samstag\n");
    expect(created.text).toContain("not marked with @");
    // Mit `due` schreibt das Werkzeug die Markierung selbst.
    const due = await call(write, "create_task", { project: project.slug, topic: a.slug, text: "Steuer abgeben", due: "2099-05-31 09:30" });
    expect(due.text).toContain("Due 2099-05-31 09:30.");
    expect(due.structuredContent).toMatchObject({ text: "Steuer abgeben bis @31.05.2099 09:30", due: "2099-05-31 09:30", dueSuggestion: null });
    expect((await call(write, "create_task", { project: project.slug, topic: a.slug, text: "Steuer @1.5.2099", due: "2099-05-31" })).isError).toBe(true);
    expect((await call(write, "create_task", { project: project.slug, topic: a.slug, text: "Steuer", due: "2099-02-31" })).isError).toBe(true);
    const forbidden = await call(write, "create_task", { project: project.slug, topic: b.slug, text: "x" });
    expect(forbidden.text).toContain("[NOT_FOUND]");
  });
});
