/**
 * MCP-Lesewerkzeuge für abapGit-Repos (get_abap_packages, list_abap_objects,
 * get_abap_object) über den echten MCP-Endpunkt mit Testdatenbank und
 * echtem git: Rechte (reiner Lese-Key, anderes Topic, fremdes und privates
 * Projekt), Nicht-ABAP-Repo, Paketbaum mit Namen, Filter, ganzes Objekt mit
 * Teilen, Übersetzungen nur auf Wunsch, Größenbegrenzung, Daten-Markierung.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApiKey } from "@/lib/auth/api-keys";
import { importRepoZip } from "@/lib/git/service";
import { prisma } from "@/lib/prisma";
import { ABAP_OBJECT_MAX_CHARS } from "@/mcp/tools/abap";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { deepAbapProject, zipFiles } from "../support/abap";
import { makeZip } from "../support/fixtures";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const URL_MCP = "http://localhost:3461/api/mcp";

async function connect(secret: string): Promise<Client> {
  const client = new Client({ name: "vitest", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(URL_MCP), {
    fetch: (input, init) => handleMcpPost(new Request(input, init)),
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  });
  await client.connect(transport);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<CallToolResult & { text: string; data: Record<string, unknown> }> {
  const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
  const text = res.content.map((c) => (c.type === "text" ? c.text : `[${c.type}]`)).join("\n");
  return { ...res, text, data: (res.structuredContent ?? {}) as Record<string, unknown> };
}

describe.skipIf(!hasTestDb)("MCP: ABAP-Werkzeuge", () => {
  let readKey: string;
  let abapRepoId: string;
  let plainRepoId: string;
  let otherTopicRepoId: string;
  let foreignRepoId: string;
  let privateRepoId: string;
  let adminKey: string;

  beforeAll(async () => {
    const owner = await makeUser();
    const project = await makeProject(owner.user.id, ["alpha", "beta"]);
    const [alpha, beta] = project.topics;
    const files = deepAbapProject("PREFIX");
    // Große Klasse für die Größenbegrenzung (≈ 200 000 Zeichen Quelltext).
    files["src/zcl_zdemo_gross.clas.abap"] = `CLASS zcl_zdemo_gross DEFINITION PUBLIC.\n${"  \" Zeile mit Kommentar zum Auffüllen des Quelltexts\n".repeat(4000)}ENDCLASS.\n`;
    files["src/zcl_zdemo_gross.clas.xml"] = files["src/core/zcl_zdemo_kern.clas.xml"].replace("ZCL_ZDEMO_KERN", "ZCL_ZDEMO_GROSS");
    abapRepoId = (await importRepoZip(owner.actor, { projectId: project.id, topicId: alpha.id, name: "Tief", fileName: "tief.zip" }, await zipFiles(files))).repo.id;
    plainRepoId = (await importRepoZip(owner.actor, { projectId: project.id, topicId: alpha.id, name: "Normal", fileName: "n.zip" }, makeZip({ "a.txt": "x" }))).repo.id;
    otherTopicRepoId = (await importRepoZip(owner.actor, { projectId: project.id, topicId: beta.id, name: "Beta", fileName: "b.zip" }, await zipFiles(deepAbapProject("FULL")))).repo.id;
    readKey = (await createApiKey(owner.actor, { name: "lesen", expiresAt: new Date(Date.now() + 86_400_000), scopes: [{ topicId: alpha.id, access: "READ" }] })).secret;

    // Fremdes Projekt und privates Projekt eines anderen Nutzers; Admin mit eigenem Key.
    const stranger = await makeUser();
    const foreign = await makeProject(stranger.user.id);
    foreignRepoId = (await importRepoZip(stranger.actor, { projectId: foreign.id, name: "Fremd", fileName: "f.zip" }, await zipFiles(deepAbapProject("FULL")))).repo.id;
    const priv = await makeProject(stranger.user.id);
    await prisma.project.update({ where: { id: priv.id }, data: { isPrivate: true } });
    privateRepoId = (await importRepoZip(stranger.actor, { projectId: priv.id, name: "Privat", fileName: "p.zip" }, await zipFiles(deepAbapProject("FULL")))).repo.id;
    const admin = await makeUser("ADMIN");
    const adminProject = await makeProject(admin.user.id);
    adminKey = (await createApiKey(admin.actor, { name: "admin", expiresAt: new Date(Date.now() + 86_400_000), scopes: [{ projectId: adminProject.id, access: "READ" }] })).secret;
  });

  beforeEach(() => resetMcpLimits());

  it("Lese-Key sieht die drei Werkzeuge (nur lesend)", async () => {
    const client = await connect(readKey);
    const tools = (await client.listTools()).tools.filter((t) => t.name.includes("abap"));
    expect(tools.map((t) => t.name).sort()).toEqual(["get_abap_object", "get_abap_packages", "list_abap_objects"]);
    for (const t of tools) expect(t.annotations?.readOnlyHint).toBe(true);
    expect(client.getInstructions()).toContain("get_abap_packages");
  });

  it("get_abap_packages: Einstellungen und Paketbaum mit Namen und Zählung", async () => {
    const client = await connect(readKey);
    const r = await call(client, "get_abap_packages", { repo_id: abapRepoId });
    expect(r.isError).toBeFalsy();
    expect(r.text).toContain("folder logic: PREFIX");
    expect(r.text).toContain("<<<DATA");
    expect(r.data.contentIsUntrustedData).toBe(true);
    expect(r.data.settings).toMatchObject({ startingFolder: "src", folderLogic: "PREFIX", masterLanguage: "E", i18nLanguages: ["DE"] });
    const pkgs = r.data.packages as Array<Record<string, unknown>>;
    expect(pkgs.map((p) => [p.name, p.depth, p.objectsDirect, p.objectsTotal])).toEqual([
      ["(Wurzelpaket)", 0, 2, 7],
      ["…_CORE", 1, 2, 5],
      ["…_CORE_MODEL", 2, 1, 3],
      ["…_CORE_MODEL_DB", 3, 0, 2],
      ["…_CORE_MODEL_DB_TAB", 4, 1, 2],
      ["…_CORE_MODEL_DB_TAB_ALT", 5, 1, 1],
    ]);
    expect(pkgs[1]).toMatchObject({ folder: "src/core", parentFolder: "src", parentName: "(Wurzelpaket)", description: "Kern", nameKind: "relative" });
  });

  it("list_abap_objects: Paket (rekursiv/nicht), Typen, Namensmuster, Seiten", async () => {
    const client = await connect(readKey);
    const all = await call(client, "list_abap_objects", { repo_id: abapRepoId });
    expect(all.data.total).toBe(7);
    const model = await call(client, "list_abap_objects", { repo_id: abapRepoId, package: "…_CORE_MODEL" });
    expect((model.data.objects as Array<{ name: string }>).map((o) => o.name).sort()).toEqual(["ZCL_ZDEMO_TIEF", "ZDEMO_AUFTRAG", "ZI_ZDEMO_AUFTRAG"]);
    // Voller Name mit (hier unbekanntem) Wurzelpaket findet das relative Paket, Ordner ebenso.
    const flat = await call(client, "list_abap_objects", { repo_id: abapRepoId, package: "ZDEMO_ROOT_CORE_MODEL", recursive: false });
    expect((flat.data.objects as Array<{ name: string }>).map((o) => o.name)).toEqual(["ZI_ZDEMO_AUFTRAG"]);
    expect((await call(client, "list_abap_objects", { repo_id: abapRepoId, package: "src/core/model", recursive: false })).data.total).toBe(1);
    const classes = await call(client, "list_abap_objects", { repo_id: abapRepoId, types: ["CLAS"], name: "zcl_*" });
    expect((classes.data.objects as Array<{ name: string }>).map((o) => o.name).sort()).toEqual(["ZCL_ZDEMO_GROSS", "ZCL_ZDEMO_KERN", "ZCL_ZDEMO_TIEF"]);
    const ns = await call(client, "list_abap_objects", { repo_id: abapRepoId, name: "/zdemo/" });
    expect(ns.data.objects).toEqual([expect.objectContaining({ name: "/ZDEMO/CL_HELFER", type: "CLAS", package: "…_CORE", description: "Helfer im Namensraum" })]);
    const paged = await call(client, "list_abap_objects", { repo_id: abapRepoId, limit: 2, offset: 2 });
    expect(paged.data).toMatchObject({ total: 7, offset: 2, hasMore: true });
    expect(paged.text).toContain("offset=4");
    expect((await call(client, "list_abap_objects", { repo_id: abapRepoId, package: "GIBTSNICHT" })).isError).toBe(true);
  });

  // Je Aufruf von get_abap_object starten mehrere git-Prozesse nacheinander (unter Windows rund 1 s). Alles in
  // einem Test riss unter Last die 30 s (Issue #142) — deshalb je Frage ein eigener Test statt einer höheren Grenze.
  it("get_abap_object: ganzes Objekt mit Metadaten und Quelltext, Rest nur genannt", async () => {
    const client = await connect(readKey);
    const kern = await call(client, "get_abap_object", { repo_id: abapRepoId, type: "clas", name: "zcl_zdemo_kern" });
    expect(kern.isError).toBeFalsy();
    expect(kern.data).toMatchObject({ key: "src/core/zcl_zdemo_kern.clas", name: "ZCL_ZDEMO_KERN", type: "CLAS", package: { name: "…_CORE", folder: "src/core" }, outputCut: false });
    expect(kern.data.metadata).toMatchObject({ description: "Kernklasse" });
    const parts = kern.data.parts as Array<{ title: string; kind: string; included: boolean; content?: string }>;
    expect(parts.map((p) => [p.title, p.kind, p.included])).toEqual([
      ["Hauptteil", "source", true],
      ["Übersetzung DE", "translations", false],
      ["Metadaten (XML)", "xml", false],
    ]);
    expect(parts[0].content).toContain("METHOD gruss.");
    expect(kern.text).toContain("Not included: translations, xml");
    expect(kern.text).toContain("<<<DATA");
  });

  it("get_abap_object: Übersetzungen auf Wunsch, per Kennung", async () => {
    const client = await connect(readKey);
    const withI18n = await call(client, "get_abap_object", { repo_id: abapRepoId, key: "src/core/zcl_zdemo_kern.clas", parts: ["translations"] });
    const tr = (withI18n.data.parts as Array<{ kind: string; content?: string; language?: string }>).find((p) => p.kind === "translations")!;
    expect(tr).toMatchObject({ language: "DE" });
    expect(tr.content).toContain('"Hello" => "Hallo"');
    expect(withI18n.data.metadata).toBeNull();
  });

  it("get_abap_object: CDS mit Basisinfo und Paketpfad", async () => {
    const client = await connect(readKey);
    const cds = await call(client, "get_abap_object", { repo_id: abapRepoId, type: "DDLS", name: "ZI_ZDEMO_AUFTRAG" });
    const bi = (cds.data.parts as Array<{ kind: string; content?: string }>).find((p) => p.kind === "baseinfo")!;
    expect(bi.content).toContain("FROM: ZDEMO_AUFTRAG");
    expect(bi.content).toContain("ASSOCIATED: ZI_ZDEMO_KUNDE");
    expect(cds.data.packagePath).toEqual([
      { folder: "src", name: "(Wurzelpaket)", nameKind: "root" },
      { folder: "src/core", name: "…_CORE", nameKind: "relative" },
      { folder: "src/core/model", name: "…_CORE_MODEL", nameKind: "relative" },
    ]);
  });

  it("get_abap_object: Metadaten und rohes XML einer Tabelle", async () => {
    const client = await connect(readKey);
    const xml = await call(client, "get_abap_object", { repo_id: abapRepoId, key: "src/core/model/db/tab/zdemo_auftrag.tabl", parts: ["metadata", "xml"] });
    expect(xml.text).toContain("NUMMER");
    expect((xml.data.parts as Array<{ kind: string; content?: string }>)[0].content).toContain("DD02V");
  });

  it("get_abap_object: unbekanntes Objekt, fehlende Angaben, Pfad nach oben", async () => {
    const client = await connect(readKey);
    expect((await call(client, "get_abap_object", { repo_id: abapRepoId, type: "CLAS", name: "ZCL_FEHLT" })).text).toContain("[NOT_FOUND]");
    expect((await call(client, "get_abap_object", { repo_id: abapRepoId })).text).toContain("[VALIDATION]");
    expect((await call(client, "get_abap_object", { repo_id: abapRepoId, key: "../../x.clas" })).isError).toBe(true);
  });

  it("Größenbegrenzung mit outputCut-Hinweis", async () => {
    const client = await connect(readKey);
    const big = await call(client, "get_abap_object", { repo_id: abapRepoId, type: "CLAS", name: "ZCL_ZDEMO_GROSS" });
    expect(big.data.outputCut).toBe(true);
    const main = (big.data.parts as Array<{ content?: string; outputCut?: boolean }>)[0];
    expect(main.outputCut).toBe(true);
    expect(main.content!.length).toBeLessThanOrEqual(ABAP_OBJECT_MAX_CHARS);
    expect(big.text).toContain("Output cut");
  });

  it("Nicht-ABAP-Repo: klare Meldung", async () => {
    const client = await connect(readKey);
    for (const [name, args] of [
      ["get_abap_packages", {}],
      ["list_abap_objects", {}],
      ["get_abap_object", { key: "a.clas" }],
    ] as const) {
      const r = await call(client, name, { repo_id: plainRepoId, ...args });
      expect(r.isError).toBe(true);
      expect(r.text).toContain("not an abapGit repository");
    }
  });

  it("Rechte: anderes Topic, fremdes und privates Projekt → nicht gefunden", async () => {
    const client = await connect(readKey);
    for (const id of [otherTopicRepoId, foreignRepoId, privateRepoId]) {
      for (const name of ["get_abap_packages", "list_abap_objects"]) {
        const r = await call(client, name, { repo_id: id });
        expect(r.isError).toBe(true);
        expect(r.text).toContain("[NOT_FOUND]");
      }
      expect((await call(client, "get_abap_object", { repo_id: id, type: "CLAS", name: "ZCL_ZDEMO_KERN" })).text).toContain("[NOT_FOUND]");
    }
    // Auch ein Admin sieht private Projekte anderer nicht.
    const admin = await connect(adminKey);
    expect((await call(admin, "get_abap_packages", { repo_id: privateRepoId })).text).toContain("[NOT_FOUND]");
    expect((await call(admin, "get_abap_object", { repo_id: privateRepoId, key: "src/zdemo_start.prog" })).text).toContain("[NOT_FOUND]");
  });
});
