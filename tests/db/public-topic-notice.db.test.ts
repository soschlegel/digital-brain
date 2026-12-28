/**
 * Hinweis beim Anlegen und Wiederherstellen in einem öffentlich geteilten
 * Topic (Issue #160): wann er erscheint — und vor allem, wann nicht
 * (abgelaufen, widerrufen, ruhend, ausgeschaltet, anderes Topic, direkt am
 * Projekt) — in Ortswahl, Formularen und Antworten der MCP-Werkzeuge.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PublicTopicNoticeAt } from "@/components/shares/public-topic-notice-at";
import type { Actor } from "@/lib/access";
import { createApiKey } from "@/lib/auth/api-keys";
import { setEntryArchived } from "@/lib/content/archive";
import { NOTE_ATTACHMENT_FOLDER } from "@/lib/content/names";
import { createNote } from "@/lib/content/notes";
import { loadWritableChoices } from "@/lib/places/choices";
import { prisma } from "@/lib/prisma";
import { setProjectMember } from "@/lib/projects/service";
import { resetRateLimits } from "@/lib/rate-limit";
import { PUBLIC_TOPIC_TEXT, PUBLIC_TOPIC_TEXT_MANY } from "@/lib/shares/public-topic-text";
import { createPublicShare, revokePublicShare } from "@/lib/shares/service";
import { isPublicSharingEnabled, setPublicSharingEnabled } from "@/lib/shares/settings";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

async function fixture() {
  const owner = await makeUser();
  const editor = await makeUser();
  const project = await makeProject(owner.user.id, ["alpha", "beta"]);
  await setProjectMember(owner.actor, project.id, editor.user.id, "EDITOR");
  const [alpha, beta] = project.topics;
  return { owner, editor, project, alpha, beta };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

const share = (f: Fixture, by: Actor = f.owner.actor) => createPublicShare(by, { kind: "TOPIC", targetId: f.alpha.id, validity: "7" });

async function notice(topicId: string | null, many = false): Promise<string> {
  const el = await PublicTopicNoticeAt({ topicId, many });
  return el ? renderToStaticMarkup(el) : "";
}

/** Als geteilt gekennzeichnete Topics der Ortswahl. */
async function marked(f: Fixture, actor: Actor): Promise<string[]> {
  const p = (await loadWritableChoices(actor, "colon")).find((x) => x.id === f.project.id)!;
  expect(p.direct).not.toBeNull();
  return p.topics.filter((t) => t.shared).map((t) => t.id);
}

async function connect(f: Fixture, scope: { projectId: string } | { topicId: string } = { projectId: f.project.id }) {
  const key = await createApiKey(f.editor.actor, { name: "k", expiresAt: null, scopes: [{ ...scope, access: "WRITE" }] });
  const client = new Client({ name: "vitest", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://localhost/api/mcp"), {
      fetch: (input, init) => handleMcpPost(new Request(input, init)),
      requestInit: { headers: { Authorization: `Bearer ${key.secret}` } },
    }),
  );
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
    const text = res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
    expect(res.isError, text).toBeFalsy();
    return { text, data: res.structuredContent as Record<string, unknown> };
  };
  return { client, call };
}

describe.skipIf(!hasTestDb)("Öffentlich geteiltes Topic: Hinweis beim Anlegen und Wiederherstellen", () => {
  let before = false;
  let admin: Awaited<ReturnType<typeof makeUser>>;
  beforeAll(async () => {
    admin = await makeUser("ADMIN");
    before = await isPublicSharingEnabled();
    await setPublicSharingEnabled(admin.actor, true);
  });
  afterAll(async () => {
    await setPublicSharingEnabled(admin.actor, before);
  });
  beforeEach(() => {
    resetRateLimits();
    resetMcpLimits();
  });

  it("Oberfläche: nur am geteilten Topic; nicht am anderen Topic und nicht direkt am Projekt", async () => {
    const f = await fixture();
    expect(await notice(f.alpha.id)).toBe("");
    expect(await marked(f, f.editor.actor)).toEqual([]);
    await share(f);
    expect(await notice(f.alpha.id)).toContain(PUBLIC_TOPIC_TEXT);
    expect(await notice(f.alpha.id, true)).toContain(PUBLIC_TOPIC_TEXT_MANY);
    expect(await notice(f.beta.id)).toBe("");
    expect(await notice(null)).toBe("");
    // Auch wer nicht geteilt hat, sieht es an der Ortswahl.
    expect(await marked(f, f.editor.actor)).toEqual([f.alpha.id]);
  });

  it("kein Hinweis, wenn der Link nichts (mehr) zeigt: abgelaufen, widerrufen, ruhend, ausgeschaltet; ein geteilter Einzelinhalt zählt nicht", async () => {
    const f = await fixture();
    const none = async () => {
      expect(await notice(f.alpha.id)).toBe("");
      expect(await marked(f, f.owner.actor)).toEqual([]);
    };
    const note = await createNote(f.owner.actor, { projectId: f.project.id, topicId: f.alpha.id, title: "Einzeln", content: "" });
    await createPublicShare(f.owner.actor, { kind: "NOTE", targetId: note.id, validity: "7" });
    await none();

    const expired = await share(f);
    await prisma.publicShare.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await none();
    const revoked = await share(f);
    await revokePublicShare(f.owner.actor, revoked.id);
    await none();

    const byEditor = await share(f, f.editor.actor);
    expect(await marked(f, f.owner.actor)).toEqual([f.alpha.id]);
    await prisma.topicMember.create({ data: { topicId: f.alpha.id, userId: f.editor.user.id, role: "VIEWER" } });
    await none();
    await revokePublicShare(f.owner.actor, byEditor.id);

    await share(f);
    await setPublicSharingEnabled(admin.actor, false);
    try {
      await none();
    } finally {
      await setPublicSharingEnabled(admin.actor, true);
    }
    expect(await notice(f.alpha.id)).toContain(PUBLIC_TOPIC_TEXT);
  });

  it("MCP: Schreibwerkzeuge nennen den Satz im geteilten Topic, sonst nirgends", async () => {
    const f = await fixture();
    await share(f);
    const { client, call } = await connect(f);
    for (const topic of ["alpha", "beta", undefined]) {
      const shared = topic === "alpha";
      const at = { project: f.project.slug, ...(topic ? { topic } : {}) };
      const check = (r: { text: string; data: Record<string, unknown> }) => {
        expect(r.data.publicTopic).toBe(shared);
        expect(r.text.includes(PUBLIC_TOPIC_TEXT), r.text).toBe(shared);
        return r;
      };
      const note = check(await call("create_note", { ...at, title: "N", content: "a" })).data;
      check(await call("update_note", { note_id: note.id, base_version: 1, append: "b" }));
      check(await call("update_note", { note_id: note.id, base_version: 2, add_tags: ["x"] }));
      const link = check(await call("create_link", { ...at, url: "https://example.org/a" })).data;
      check(await call("update_link", { link_id: link.id, base_version: 1, description: "neu" }));
      const file = check(await call("upload_file", { ...at, name: "a.txt", text: "a" })).data;
      check(await call("replace_file", { file_id: file.id, base_version: 1, text: "b" }));
      check(await call("request_file_upload", { ...at, name: "b.pdf" }));
      check(await call("request_file_upload", { file_id: file.id, base_version: 2 }));
      const diagram = check(await call("create_diagram", { ...at, title: "G", content: "flowchart LR\n a-->b" })).data;
      check(await call("update_diagram", { diagram_id: diagram.id, base_version: 1, title: "G2" }));
      check(await call("create_task", { ...at, text: "Etwas tun" }));

      // Archivieren macht nichts öffentlich, Wiederherstellen schon.
      for (const [type, id] of [["note", note.id], ["link", link.id]]) {
        const archived = await call("set_archived", { type, id, archived: true });
        expect(archived.data.publicTopic).toBe(false);
        expect(archived.text).not.toContain(PUBLIC_TOPIC_TEXT);
        check(await call("set_archived", { type, id, archived: false }));
      }
      // Lose Datei im Ordner der Notiz-Anhänge: Der Link zeigt sie nicht.
      const attachment = await call("upload_file", { ...at, folder: NOTE_ATTACHMENT_FOLDER, name: "c.txt", text: "c" });
      expect(attachment.data.publicTopic).toBe(false);
      expect(attachment.text).not.toContain(PUBLIC_TOPIC_TEXT);
    }
    await client.close();
  });

  it("MCP: list_projects kennzeichnet geteilte Topics, aber nur sichtbare; nach dem Widerruf nicht mehr", async () => {
    const f = await fixture();
    const s = await share(f);
    const topicsOf = (r: { data: Record<string, unknown> }) =>
      (r.data.projects as Array<{ topics: Array<{ slug: string; publiclyShared: boolean }> }>).flatMap((p) => p.topics).map((t) => [t.slug, t.publiclyShared]);
    const all = await connect(f);
    const listed = await all.call("list_projects", {});
    expect(new Map(topicsOf(listed) as Array<[string, boolean]>)).toEqual(new Map([["alpha", true], ["beta", false]]));
    expect(listed.text).toContain("PUBLICLY SHARED");

    const onlyBeta = await connect(f, { topicId: f.beta.id });
    const limited = await onlyBeta.call("list_projects", {});
    expect(topicsOf(limited)).toEqual([["beta", false]]);
    expect(limited.text).not.toContain("PUBLICLY SHARED");

    await revokePublicShare(f.owner.actor, s.id);
    expect((await all.call("list_projects", {})).text).not.toContain("PUBLICLY SHARED");
    await all.client.close();
    await onlyBeta.client.close();
  });

  it("setEntryArchived nennt den Ort des Eintrags", async () => {
    const f = await fixture();
    const n = await createNote(f.owner.actor, { projectId: f.project.id, topicId: f.alpha.id, title: "T", content: "" });
    expect(await setEntryArchived(f.owner.actor, "note", n.id, true)).toEqual({ changed: true, title: "T", topicId: f.alpha.id });
  });
});
