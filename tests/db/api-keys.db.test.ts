/**
 * API-Keys bearbeiten (updateApiKey) und löschen (deleteApiKey,
 * deleteInactiveApiKeys; nur inaktive, nur eigene) gegen die Testdatenbank: Besitzer und
 * Web-Sitzung, widerrufene Keys, Scope-Prüfung wie beim Anlegen, Ersetzen
 * der Scopes, Scopes ohne Zugriff, Ablauf, Transfer, Audit — und dass eine
 * Einschränkung beim nächsten Aufruf mit demselben Key greift (lib/access
 * und der echte MCP-Handler).
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { beforeEach, describe, expect, it } from "vitest";

import { requireContentRole, type Actor } from "@/lib/access";
import { actorFromApiKey, createApiKey, deleteApiKey, deleteInactiveApiKeys, getApiKey, listApiKeys, revokeApiKey, updateApiKey } from "@/lib/auth/api-keys";
import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const URL_MCP = "http://localhost:3460/api/mcp";
const DAY = 86_400_000;

async function toolNames(secret: string): Promise<string[]> {
  const client = new Client({ name: "vitest", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(URL_MCP), {
    fetch: (input, init) => handleMcpPost(new Request(input, init)),
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  });
  await client.connect(transport);
  const names = (await client.listTools()).tools.map((t) => t.name);
  await client.close();
  return names;
}

async function scopeRows(keyId: string) {
  const rows = await prisma.apiKeyScope.findMany({ where: { apiKeyId: keyId }, select: { projectId: true, topicId: true, access: true } });
  return rows.map((r) => (r.projectId ? `p:${r.projectId}:${r.access}` : `t:${r.topicId}:${r.access}`)).sort();
}

describe.skipIf(!hasTestDb)("API-Keys bearbeiten", () => {
  beforeEach(() => resetMcpLimits());

  async function setup() {
    const owner = await makeUser();
    const project = await makeProject(owner.user.id, ["alpha", "beta"]);
    const [alpha, beta] = project.topics;
    const key = await createApiKey(owner.actor, {
      name: "Laptop",
      expiresAt: new Date(Date.now() + 30 * DAY),
      scopes: [{ topicId: alpha.id, access: "READ" }],
    });
    return { owner, project, alpha, beta, key };
  }

  it("nur der Besitzer, nur per Web-Sitzung; fremde und unbekannte Keys wie nicht vorhanden", async () => {
    const { owner, key } = await setup();
    const stranger = await makeUser();
    const admin = await makeUser("ADMIN");

    const foreign = await updateApiKey(stranger.actor, key.id, { name: "fremd" }).catch((e: Error) => e);
    const missing = await updateApiKey(stranger.actor, "gibt-es-nicht", { name: "fremd" }).catch((e: Error) => e);
    expect(foreign).toBeInstanceOf(NotFoundError);
    expect(missing).toBeInstanceOf(NotFoundError);
    expect((foreign as Error).message).toBe((missing as Error).message);
    // Auch Admins bearbeiten keine fremden Keys (Widerrufen dürfen sie).
    await expect(updateApiKey(admin.actor, key.id, { name: "admin" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(getApiKey(stranger.actor, key.id)).rejects.toBeInstanceOf(NotFoundError);

    // Über einen API-Key — auch den eigenen — geht keine Verwaltung.
    const keyActor = (await actorFromApiKey(key.secret)) as Actor;
    await expect(updateApiKey(keyActor, key.id, { name: "selbst" })).rejects.toBeInstanceOf(AccessDeniedError);

    expect((await prisma.apiKey.findUniqueOrThrow({ where: { id: key.id } })).name).toBe("Laptop");
    expect(await prisma.auditLog.count({ where: { action: "apikey.update", entityId: key.id } })).toBe(0);
    void owner;
  });

  it("widerrufener Key lässt sich nicht bearbeiten", async () => {
    const { owner, key } = await setup();
    await revokeApiKey(owner.actor, key.id);
    await expect(updateApiKey(owner.actor, key.id, { name: "neu" })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateApiKey(owner.actor, key.id, { expiresAt: new Date(Date.now() + DAY) })).rejects.toBeInstanceOf(ValidationError);
    expect(await actorFromApiKey(key.secret)).toBeNull();
  });

  it("ersetzt die Scopes als Ganzes; Geheimnis, Präfix und Hash bleiben; Audit mit Vorher/Nachher", async () => {
    const { owner, project, alpha, beta, key } = await setup();
    const before = await prisma.apiKey.findUniqueOrThrow({ where: { id: key.id } });

    const res = await updateApiKey(owner.actor, key.id, {
      name: "  Laptop neu ",
      scopes: [
        { topicId: beta.id, access: "WRITE" },
        { projectId: project.id, access: "READ" },
        // doppeltes Ziel: das erste gewinnt (wie beim Anlegen)
        { topicId: beta.id, access: "READ" },
      ],
      transferAccess: "SEND",
    });
    expect(res.changed).toBe(true);
    expect(await scopeRows(key.id)).toEqual([`p:${project.id}:READ`, `t:${beta.id}:WRITE`].sort());

    const after = await prisma.apiKey.findUniqueOrThrow({ where: { id: key.id } });
    expect(after.name).toBe("Laptop neu");
    expect(after.transferAccess).toBe("SEND");
    expect(after.prefix).toBe(before.prefix);
    expect(after.hash).toBe(before.hash);
    expect(after.expiresAt?.getTime()).toBe(before.expiresAt?.getTime());

    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "apikey.update", entityId: key.id } });
    expect(log.channel).toBe("WEB");
    expect(log.userId).toBe(owner.user.id);
    const details = log.details as Record<string, unknown>;
    expect(details).toMatchObject({
      prefix: before.prefix,
      reactivated: false,
      before: { name: "Laptop", transferAccess: "NONE", scopes: [{ topicId: alpha.id, access: "READ" }] },
      after: { name: "Laptop neu", transferAccess: "SEND" },
    });
    expect((details.after as { scopes: unknown[] }).scopes).toHaveLength(2);
    const raw = JSON.stringify(details);
    expect(raw).not.toContain(before.hash);
    expect(raw).not.toContain(key.secret.slice(before.prefix.length + 1));

    // Nichts geändert: kein Schreiben, kein weiterer Audit-Eintrag
    const same = await updateApiKey(owner.actor, key.id, {
      name: "Laptop neu",
      scopes: [
        { projectId: project.id, access: "READ" },
        { topicId: beta.id, access: "WRITE" },
      ],
      transferAccess: "SEND",
    });
    expect(same.changed).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: "apikey.update", entityId: key.id } })).toBe(1);
  });

  it("Scope auf fremdes oder unsichtbares Ziel abgelehnt, nichts geändert", async () => {
    const { owner, alpha, key } = await setup();
    const stranger = await makeUser();
    const foreign = await makeProject(stranger.user.id, ["x"]);
    await expect(updateApiKey(owner.actor, key.id, { scopes: [{ projectId: foreign.id, access: "READ" }] })).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateApiKey(owner.actor, key.id, { name: "egal", scopes: [{ topicId: foreign.topics[0].id, access: "WRITE" }] })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(updateApiKey(owner.actor, key.id, { scopes: [{ topicId: "gibt-es-nicht", access: "READ" }] })).rejects.toBeInstanceOf(NotFoundError);
    expect(await scopeRows(key.id)).toEqual([`t:${alpha.id}:READ`]);
    expect((await prisma.apiKey.findUniqueOrThrow({ where: { id: key.id } })).name).toBe("Laptop");
  });

  it("wie beim Anlegen: ohne Scope nur mit Transfer-Recht", async () => {
    const { owner, key } = await setup();
    await expect(updateApiKey(owner.actor, key.id, { scopes: [] })).rejects.toThrow(/Mindestens ein Projekt oder Topic/);
    await expect(updateApiKey(owner.actor, key.id, { scopes: [], transferAccess: "NONE" })).rejects.toBeInstanceOf(ValidationError);
    await updateApiKey(owner.actor, key.id, { scopes: [], transferAccess: "READ_SEND" });
    expect(await scopeRows(key.id)).toEqual([]);
    const actor = await actorFromApiKey(key.secret);
    expect(actor?.kind === "apiKey" && actor.transfer).toBe("READ_SEND");
    // Transfer wieder aus, solange keine Scopes da sind: abgelehnt
    await expect(updateApiKey(owner.actor, key.id, { transferAccess: "NONE" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("Einschränkung greift beim nächsten Aufruf desselben Keys (lib/access)", async () => {
    const { owner, project, alpha, beta } = await setup();
    const key = await createApiKey(owner.actor, { name: "breit", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] });
    const target = { projectId: project.id, topicId: beta.id };

    expect(await requireContentRole((await actorFromApiKey(key.secret))!, target, "EDITOR")).toBe("EDITOR");

    await updateApiKey(owner.actor, key.id, { scopes: [{ topicId: alpha.id, access: "READ" }] });
    const narrowed = (await actorFromApiKey(key.secret))!;
    await expect(requireContentRole(narrowed, target, "VIEWER")).rejects.toBeInstanceOf(NotFoundError);
    expect(await requireContentRole(narrowed, { projectId: project.id, topicId: alpha.id }, "VIEWER")).toBe("VIEWER");
    await expect(requireContentRole(narrowed, { projectId: project.id, topicId: alpha.id }, "EDITOR")).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("MCP: WRITE → READ entfernt die Schreibwerkzeuge, Transfer-Recht schaltet Werkzeuge frei — ohne neuen Key", async () => {
    const { owner, project } = await setup();
    const key = await createApiKey(owner.actor, { name: "mcp", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] });
    const first = await toolNames(key.secret);
    expect(first).toContain("create_note");
    expect(first).not.toContain("list_transfer");

    await updateApiKey(owner.actor, key.id, { scopes: [{ projectId: project.id, access: "READ" }], transferAccess: "READ_SEND" });
    const second = await toolNames(key.secret);
    expect(second).not.toContain("create_note");
    expect(second).not.toContain("update_note");
    expect(second).toContain("search");
    expect(second).toContain("list_transfer");
    expect(second).toContain("send_to_devices");

    await updateApiKey(owner.actor, key.id, { transferAccess: "NONE" });
    expect(await toolNames(key.secret)).not.toContain("send_to_devices");
  });

  it("Ablauf: vergangenes Datum abgelehnt, entfernen, abgelaufenen Key wieder aktivieren (Audit)", async () => {
    const { owner, key } = await setup();
    await expect(updateApiKey(owner.actor, key.id, { expiresAt: new Date(Date.now() - 1000) })).rejects.toBeInstanceOf(ValidationError);

    await updateApiKey(owner.actor, key.id, { expiresAt: null });
    expect((await prisma.apiKey.findUniqueOrThrow({ where: { id: key.id } })).expiresAt).toBeNull();

    await prisma.apiKey.update({ where: { id: key.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await actorFromApiKey(key.secret)).toBeNull();
    // Nur den Namen ändern lässt ihn abgelaufen
    await updateApiKey(owner.actor, key.id, { name: "noch alt" });
    expect(await actorFromApiKey(key.secret)).toBeNull();

    const until = new Date(Date.now() + 90 * DAY);
    await updateApiKey(owner.actor, key.id, { expiresAt: until });
    expect(await actorFromApiKey(key.secret)).not.toBeNull();
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "apikey.update", entityId: key.id }, orderBy: { createdAt: "desc" } });
    expect(log.details).toMatchObject({ reactivated: true, after: { expiresAt: until.toISOString() } });
  });

  it("Scopes auf Ziele ohne Zugriff: gekennzeichnet, nicht neu setzbar, beim Ersetzen entfernt", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const own = await makeProject(owner.user.id);
    const shared = await makeProject(other.user.id, ["t"]);
    await prisma.projectMember.create({ data: { projectId: shared.id, userId: owner.user.id, role: "VIEWER" } });
    const key = await createApiKey(owner.actor, {
      name: "geteilt",
      expiresAt: null,
      scopes: [
        { projectId: shared.id, access: "READ" },
        { projectId: own.id, access: "WRITE" },
      ],
    });
    // Recht entzogen
    await prisma.projectMember.deleteMany({ where: { projectId: shared.id, userId: owner.user.id } });

    const listed = (await listApiKeys(owner.actor)).find((k) => k.id === key.id)!;
    expect(listed.scopes.map((s) => [s.project?.id, s.available]).sort()).toEqual(
      [
        [shared.id, false],
        [own.id, true],
      ].sort(),
    );
    // Wirkungslos schon vorher (Minimum aus Nutzerrecht und Scope)
    await expect(requireContentRole((await actorFromApiKey(key.secret))!, { projectId: shared.id }, "VIEWER")).rejects.toBeInstanceOf(NotFoundError);

    // Nicht erneut setzbar …
    await expect(updateApiKey(owner.actor, key.id, { scopes: [{ projectId: shared.id, access: "READ" }, { projectId: own.id, access: "WRITE" }] })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    // … nur den Namen ändern lässt ihn stehen (wird nicht stillschweigend gelöscht) …
    await updateApiKey(owner.actor, key.id, { name: "geteilt 2" });
    expect(await scopeRows(key.id)).toEqual([`p:${own.id}:WRITE`, `p:${shared.id}:READ`].sort());
    // … Ersetzen der Scopes (wie es das Formular immer tut) entfernt ihn.
    await updateApiKey(owner.actor, key.id, { scopes: [{ projectId: own.id, access: "WRITE" }] });
    expect(await scopeRows(key.id)).toEqual([`p:${own.id}:WRITE`]);
  });
});

describe.skipIf(!hasTestDb)("API-Keys löschen", () => {
  const PAST = () => new Date(Date.now() - 1000);

  async function setup() {
    const owner = await makeUser();
    const project = await makeProject(owner.user.id);
    const make = (name: string) => createApiKey(owner.actor, { name, expiresAt: null, scopes: [{ projectId: project.id, access: "READ" }] });
    const expire = (id: string) => prisma.apiKey.update({ where: { id }, data: { expiresAt: PAST() } });
    return { owner, make, expire };
  }

  const exists = async (id: string) => (await prisma.apiKey.count({ where: { id } })) === 1;
  const deletions = (id: string) => prisma.auditLog.findMany({ where: { action: "apikey.delete", entityId: id } });

  it("widerrufener Key: samt Scopes weg, Audit mit Name, Präfix und Zeiten, aber ohne Hash", async () => {
    const { owner, make } = await setup();
    const key = await make("Altes Tablet");
    await revokeApiKey(owner.actor, key.id);
    const row = await prisma.apiKey.findUniqueOrThrow({ where: { id: key.id } });

    await deleteApiKey(owner.actor, key.id);
    expect(await exists(key.id)).toBe(false);
    expect(await scopeRows(key.id)).toEqual([]);
    expect(await actorFromApiKey(key.secret)).toBeNull();

    const logs = await deletions(key.id);
    expect(logs).toHaveLength(1);
    expect(logs[0].userId).toBe(owner.user.id);
    expect(logs[0].channel).toBe("WEB");
    expect(logs[0].details).toEqual({ name: "Altes Tablet", prefix: key.prefix, expiresAt: null, revokedAt: row.revokedAt!.toISOString() });
    const raw = JSON.stringify(logs[0]);
    expect(raw).not.toContain(row.hash);
    expect(raw).not.toContain(key.secret.slice(key.prefix.length + 1));

    // Schon gelöscht: wie nicht vorhanden
    await expect(deleteApiKey(owner.actor, key.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("abgelaufener Key lässt sich löschen, ein aktiver erst nach dem Widerruf", async () => {
    const { owner, make, expire } = await setup();
    const expired = await make("abgelaufen");
    await expire(expired.id);
    await deleteApiKey(owner.actor, expired.id);
    expect(await exists(expired.id)).toBe(false);

    const active = await make("aktiv");
    const refused = await deleteApiKey(owner.actor, active.id).catch((e: Error) => e);
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as Error).message).toMatch(/erst widerrufen/);
    expect(await actorFromApiKey(active.secret)).not.toBeNull();
    expect(await deletions(active.id)).toHaveLength(0);
  });

  it("fremde Keys wie nicht vorhanden, auch für Admins; über einen API-Key gar nicht", async () => {
    const { owner, make } = await setup();
    const key = await make("fremd");
    const other = await make("handelnd");
    const keyActor = (await actorFromApiKey(other.secret)) as Actor;
    await revokeApiKey(owner.actor, key.id);

    for (const who of [await makeUser(), await makeUser("ADMIN")]) {
      const foreign = await deleteApiKey(who.actor, key.id).catch((e: Error) => e);
      const missing = await deleteApiKey(who.actor, "gibt-es-nicht").catch((e: Error) => e);
      expect(foreign).toBeInstanceOf(NotFoundError);
      expect(missing).toBeInstanceOf(NotFoundError);
      expect((foreign as Error).message).toBe((missing as Error).message);
      expect(await deleteInactiveApiKeys(who.actor, [key.id])).toBe(0);
    }
    await expect(deleteApiKey(keyActor, key.id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(deleteInactiveApiKeys(keyActor, [key.id])).rejects.toBeInstanceOf(AccessDeniedError);
    expect(await exists(key.id)).toBe(true);
    expect(await deletions(key.id)).toHaveLength(0);
  });

  it("Sammellöschen: nur genannte, eigene, inaktive Keys; je Key ein Audit-Eintrag", async () => {
    const { owner, make, expire } = await setup();
    const revoked = await make("widerrufen");
    const expired = await make("abgelaufen");
    const active = await make("aktiv");
    const unnamed = await make("nicht genannt");
    await revokeApiKey(owner.actor, revoked.id);
    await revokeApiKey(owner.actor, unnamed.id);
    await expire(expired.id);
    const stranger = await setup();
    const foreign = await stranger.make("fremd");
    await revokeApiKey(stranger.owner.actor, foreign.id);

    expect(await deleteInactiveApiKeys(owner.actor, [revoked.id, expired.id, active.id, foreign.id, "gibt-es-nicht"])).toBe(2);
    expect((await listApiKeys(owner.actor)).map((k) => k.id).sort()).toEqual([active.id, unnamed.id].sort());
    expect(await exists(foreign.id)).toBe(true);
    expect(await deletions(revoked.id)).toHaveLength(1);
    expect(await deletions(expired.id)).toHaveLength(1);
    expect(await deletions(active.id)).toHaveLength(0);
  });

  it("gleichzeitig reaktivierter Key bleibt stehen", async () => {
    const { owner, make, expire } = await setup();
    const key = await make("knapp");
    await expire(key.id);

    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const hasLock = new Promise<void>((resolve) => (locked = resolve));
    // Reaktivierung hält die Zeile, bis das Löschen darauf wartet.
    const reactivate = prisma.$transaction(
      async (tx) => {
        await tx.apiKey.update({ where: { id: key.id }, data: { expiresAt: new Date(Date.now() + DAY) } });
        locked();
        await gate;
      },
      { timeout: 20_000 },
    );
    await hasLock;
    const deletion = deleteApiKey(owner.actor, key.id).catch((e: Error) => e);
    try {
      await expect
        .poll(async () => {
          const rows = await prisma.$queryRaw<Array<{ n: number }>>`
            SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`;
          return rows[0].n;
        })
        .toBeGreaterThan(0);
    } finally {
      release();
    }
    await reactivate;
    expect(await deletion).toBeInstanceOf(ValidationError);
    expect(await actorFromApiKey(key.secret)).not.toBeNull();
    expect(await deletions(key.id)).toHaveLength(0);
  });
});
