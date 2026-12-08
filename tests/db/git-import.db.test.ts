/**
 * ZIP-Import und ABAP-Ansicht mit Datenbank und echtem git: Rechte (wie
 * Push bzw. Repo anlegen), neues Repo aus ZIP, neuer Stand im vorhandenen
 * Repo (Baum vollständig ersetzt), Spiegel abgelehnt, Aufräumen bei
 * fehlerhaftem ZIP, AuditLog, Index-Job, Objektliste und Objektseite.
 */
import { describe, expect, it } from "vitest";

import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import { findAbapObjectKey, getAbapObject, getAbapOverview, getRepoContentSummary, isAbapRepo } from "@/lib/git/abap/service";
import { createRepo, getRepoLog, getRepoTree, importRepoZip } from "@/lib/git/service";
import { prisma } from "@/lib/prisma";

import { deepAbapProject, demoAbapProject, zipFiles } from "../support/abap";
import { makeZip } from "../support/fixtures";

import { hasTestDb, makeProject, makeUser } from "./helpers";

describe.skipIf(!hasTestDb)("ZIP-Import und ABAP-Ansicht", () => {
  it("neues Repo aus ZIP, zweiter Import als sauberer Commit, Rechte, ABAP-Objekte", async () => {
    const { user: owner, actor } = await makeUser();
    const { actor: viewer } = await makeUser();
    const { actor: stranger } = await makeUser();
    const project = await makeProject(owner.id);
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.userId, role: "VIEWER" } });
    const zip1 = await zipFiles(demoAbapProject(), { rootFolder: "demo-export" });

    // Rechte: Lesen genügt nicht, Fremde sehen nichts.
    await expect(importRepoZip(viewer, { projectId: project.id, name: "x", fileName: "a.zip" }, zip1)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(importRepoZip(stranger, { projectId: project.id, name: "x", fileName: "a.zip" }, zip1)).rejects.toBeInstanceOf(NotFoundError);

    const first = await importRepoZip(actor, { projectId: project.id, name: "Demo ABAP", fileName: "demo-export.zip" }, zip1);
    expect(first).toMatchObject({ created: true, changed: true, strippedRoot: "demo-export", files: 14 });
    expect(first.repo).toMatchObject({ slug: "demo-abap", kind: "HOSTED", defaultBranch: "main" });
    expect(first.repo.lastPushedAt).not.toBeNull();
    const root = (await getRepoTree(viewer, first.repo.id))!;
    expect(root.entries.map((e) => e.name)).toEqual(["src", ".abapgit.xml"]);
    const log1 = (await getRepoLog(viewer, first.repo.id))!;
    expect(log1.commits[0]).toMatchObject({ subject: "ZIP-Import demo-export.zip", committerName: "Digital Brain" });
    expect(log1.commits[0].authorEmail).toBe(`nutzer-${actor.userId}@digital-brain.invalid`);

    const audit = await prisma.auditLog.findFirst({ where: { action: "repo.import", entityId: first.repo.id } });
    expect(audit?.details).toMatchObject({ fileName: "demo-export.zip", files: 14, created: true, changed: true });
    const status = await prisma.indexStatus.findUnique({ where: { sourceType_sourceId: { sourceType: "REPO", sourceId: first.repo.id } } });
    expect(status?.state).toBe("PENDING");

    // ABAP-Ansicht
    expect(await isAbapRepo(viewer, first.repo.id)).toBe(true);
    const overview = (await getAbapOverview(viewer, first.repo.id))!;
    expect(overview.packages.map((p) => [p.folder, p.description])).toEqual([
      ["src", "Demo-Rechner"],
      ["src/ddic", "Dictionary-Objekte"],
    ]);
    const cls = overview.packages[0].groups.find((g) => g.type === "clas")!.objects[0];
    expect(cls).toMatchObject({ name: "ZCL_DEMO_RECHNER", typeLabel: "Klasse", description: "Einfacher Demo-Rechner", key: "src/zcl_demo_rechner.clas" });
    const obj = await getAbapObject(viewer, first.repo.id, { key: cls.key });
    expect(obj.sections.map((s) => s.title)).toEqual(["Hauptteil", "Testklassen", "Metadaten (XML)"]);
    expect(obj.sections[0].file?.text).toContain("rv_summe = iv_a + iv_b.");
    expect(obj.metadata.facts).toContainEqual(["Final", "ja"]);
    const fg = await getAbapObject(viewer, first.repo.id, { key: "src/zfg_demo.fugr" });
    expect(fg.sections.map((s) => s.title)).toContain("Funktionsbaustein Z_DEMO_VERDOPPELN – Verdoppelt einen Wert");
    const tab = await getAbapObject(viewer, first.repo.id, { key: "src/ddic/zdemo_rechnung.tabl" });
    expect(tab.metadata.tables[0].rows.map((r) => r[0])).toEqual(["MANDT", "NUMMER", "BETRAG"]);
    await expect(getAbapObject(stranger, first.repo.id, { key: cls.key })).rejects.toBeInstanceOf(NotFoundError);
    await expect(getAbapObject(viewer, first.repo.id, { key: "src/fehlt.clas" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(getAbapObject(viewer, first.repo.id, { key: "../x.clas" })).rejects.toThrow();

    // Zweiter Import ins vorhandene Repo: Interface entfernt, Klasse geändert.
    await expect(importRepoZip(viewer, { repoId: first.repo.id, fileName: "b.zip" }, zip1)).rejects.toBeInstanceOf(AccessDeniedError);
    const zip2 = await zipFiles(demoAbapProject({ zweiteFassung: true }));
    const second = await importRepoZip(actor, { repoId: first.repo.id, fileName: "demo-2.zip", message: "Neuer Export aus dem System" }, zip2);
    expect(second).toMatchObject({ created: false, changed: true, strippedRoot: null, files: 12 });
    const log2 = (await getRepoLog(viewer, first.repo.id))!;
    expect(log2.commits.map((c) => c.subject)).toEqual(["Neuer Export aus dem System", "ZIP-Import demo-export.zip"]);
    const src = (await getRepoTree(viewer, first.repo.id, { path: "src" }))!;
    expect(src.entries.some((e) => e.name.startsWith("zif_demo_rechner"))).toBe(false);
    const obj2 = await getAbapObject(viewer, first.repo.id, { key: cls.key });
    expect(obj2.sections[0].file?.text).toContain("zweite Fassung");
    // Alter Stand bleibt über den Commit erreichbar.
    const old = await getAbapObject(viewer, first.repo.id, { key: "src/zif_demo_rechner.intf", ref: first.commit });
    expect(old.metadata.description).toBe("Schnittstelle des Rechners");

    // Gleicher Inhalt → kein neuer Commit.
    const same = await importRepoZip(actor, { repoId: first.repo.id, fileName: "demo-2.zip" }, zip2);
    expect(same).toMatchObject({ changed: false, commit: second.commit });
  });

  it("tiefe Struktur (5 Ebenen, Namensraum-Ordner) mit FULL und PREFIX: Import vollständig, Baum, Zusammenfassung, Objektseite", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id);
    for (const logic of ["PREFIX", "FULL"] as const) {
      const files = deepAbapProject(logic);
      const r = await importRepoZip(actor, { projectId: project.id, name: `Tief ${logic}`, fileName: `tief-${logic}.zip` }, await zipFiles(files, { rootFolder: "export" }));
      expect(r.files).toBe(Object.keys(files).length);

      // Zusammenfassung: genau, was im ZIP war.
      const summary = (await getRepoContentSummary(actor, r.repo.id, r.commit))!;
      expect(summary).toMatchObject({ files: 20, folders: 6, maxDepth: 6, abap: { packages: 6, objects: 6 } });

      const overview = (await getAbapOverview(actor, r.repo.id))!;
      expect(overview.settings).toMatchObject({ folderLogic: logic, startingFolder: "src" });
      expect(overview.packages.map((p) => p.name)).toEqual(
        logic === "FULL"
          ? ["(Wurzelpaket)", "ZDEMO_CORE", "ZDEMO_CORE_MODEL", "/ZDEMO/DB", "/ZDEMO/TAB", "ZDEMO_ALT"]
          : ["(Wurzelpaket)", "…_CORE", "…_CORE_MODEL", "…_CORE_MODEL_DB", "…_CORE_MODEL_DB_TAB", "…_CORE_MODEL_DB_TAB_ALT"],
      );
      expect(overview.packages.map((p) => [p.depth, p.direct, p.total])).toEqual([
        [0, 1, 6],
        [1, 2, 5],
        [2, 1, 3],
        [3, 0, 2],
        [4, 1, 2],
        [5, 1, 1],
      ]);
      expect(overview.packages[3].description).toBeNull();
      const deepest = overview.packages[5].groups[0].objects[0];
      expect(deepest).toMatchObject({ name: "ZCL_ZDEMO_TIEF", description: "Ganz unten in Ebene fünf" });
      const obj = await getAbapObject(actor, r.repo.id, { key: deepest.key });
      expect(obj.packagePath.map((c) => c.name)).toEqual(overview.packages.map((p) => p.name));
      expect(await findAbapObjectKey(actor, r.repo.id, { type: "CLAS", name: "/zdemo/cl_helfer" })).toMatch(/#zdemo#cl_helfer\.clas$/);

      // Übersetzung und Basisinfo als eigene, gelesene Teile.
      const kern = await getAbapObject(actor, r.repo.id, { key: `${overview.packages[1].folder}/zcl_zdemo_kern.clas` });
      const tr = kern.sections.find((s) => s.kind === "i18n")!;
      expect(tr.translation).toMatchObject({ ok: true, language: "de", entries: [{ original: "Hello", translation: "Hallo" }, { original: "Two lines" }] });
      const cds = await getAbapObject(actor, r.repo.id, { key: `${overview.packages[2].folder}/zi_zdemo_auftrag.ddls` });
      expect(cds.sections.map((s) => s.title)).toEqual(["CDS-Quelltext", "Basisinfo", "Metadaten (XML)"]);
      expect(cds.sections[1].baseinfo).toMatchObject({ ok: true, lists: [{ key: "FROM", items: ["ZDEMO_AUFTRAG"] }, { key: "ASSOCIATED", items: ["ZI_ZDEMO_KUNDE"] }, {}, {}, {}] });
    }
  });

  it("Spiegel abgelehnt, kaputtes ZIP räumt das neue Repo weg, Eingaben geprüft", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, ["Thema"]);
    const topic = await prisma.topic.findFirstOrThrow({ where: { projectId: project.id } });
    const mirror = await prisma.repo.create({
      data: { projectId: project.id, slug: "spiegel", name: "Spiegel", kind: "MIRROR", defaultBranch: "main", remoteUrl: "https://example.invalid/x.git", createdById: owner.id },
    });
    await expect(importRepoZip(actor, { repoId: mirror.id, fileName: "a.zip" }, makeZip({ "a.txt": "x" }))).rejects.toThrow(/Spiegel/);

    await expect(importRepoZip(actor, { projectId: project.id, topicId: topic.id, name: "Boese", fileName: "b.zip" }, makeZip({ "../x.txt": "x" }))).rejects.toBeInstanceOf(ValidationError);
    expect(await prisma.repo.count({ where: { projectId: project.id, name: "Boese" } })).toBe(0);

    await expect(importRepoZip(actor, { fileName: "a.zip" }, makeZip({ "a.txt": "x" }))).rejects.toThrow();
    await expect(importRepoZip(actor, { projectId: project.id, fileName: "a.zip" }, makeZip({ "a.txt": "x" }))).rejects.toThrow(/Name/);

    // Topic-Repo, Datenstrom statt Puffer, Grenze der ZIP-Größe beim Lesen.
    const stream = new Blob([new Uint8Array(makeZip({ "liesmich.txt": "hallo" }))]).stream();
    const r = await importRepoZip(actor, { projectId: project.id, topicId: topic.id, name: "Notizen", fileName: "n.zip" }, stream);
    expect(r.repo.topicId).toBe(topic.id);
    const big = new Blob([new Uint8Array(2048)]).stream();
    await expect(
      importRepoZip(actor, { repoId: r.repo.id, fileName: "gross.zip" }, big, { maxZipBytes: 1024, maxFiles: 10, maxTotalBytes: 1e6, maxFileBytes: 1e6 }),
    ).rejects.toThrow(/größer als/);

    // Vorhandenes leeres Repo mit anderem Standard-Branch: Branch wird angelegt.
    const empty = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: "Leer", defaultBranch: "trunk" });
    const e = await importRepoZip(actor, { repoId: empty.id, fileName: "e.zip" }, makeZip({ "a.txt": "x" }));
    expect(e.changed).toBe(true);
    expect((await getRepoTree(actor, empty.id))!.ref).toBe("trunk");
  });
});
