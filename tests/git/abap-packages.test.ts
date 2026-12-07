/**
 * ABAP-Paketbaum (rein): `.abapgit.xml`, Ordnerlogik PREFIX/FULL/MIXED und
 * ohne Datei, Namensräume, tiefe Bäume mit Zählung, Brotkrume; dazu der
 * PO-Leser (Übersetzungen) und die CDS-Basisinfo.
 */
import { describe, expect, it } from "vitest";

import { folderStats, groupAbapObjects } from "@/lib/git/abap/files";
import { parseBaseinfo, parsePo, PO_MAX_LINES } from "@/lib/git/abap/i18n";
import {
  buildPackageTree,
  commonFolder,
  derivePackageName,
  normalizeStartingFolder,
  packageAnchor,
  packageNameFromDevc,
  packagePath,
  parseDotAbapgit,
  type AbapRepoSettings,
} from "@/lib/git/abap/packages";
import { packageCrumbs } from "@/lib/git/abap/service";

import { deepAbapProject } from "../support/abap";

const settings = (folderLogic: string, startingFolder = "src"): AbapRepoSettings => ({ startingFolder, folderLogic, masterLanguage: "E", i18nLanguages: [] });

describe(".abapgit.xml", () => {
  it("liest Startordner, Ordnerlogik, Sprachen (mit und ohne abapGit-Hülle)", () => {
    const s = parseDotAbapgit(deepAbapProject("FULL")[".abapgit.xml"]);
    expect(s).toEqual({ startingFolder: "src", folderLogic: "FULL", masterLanguage: "E", i18nLanguages: ["DE"] });
    const wrapped = `<?xml version="1.0"?><abapGit version="v1.0.0"><asx:abap xmlns:asx="http://www.sap.com/abapxml"><asx:values><DATA><MASTER_LANGUAGE>D</MASTER_LANGUAGE><STARTING_FOLDER>/</STARTING_FOLDER></DATA></asx:values></asx:abap></abapGit>`;
    // Ohne FOLDER_LOGIC gilt die Vorgabe von abapGit: PREFIX.
    expect(parseDotAbapgit(wrapped)).toMatchObject({ startingFolder: "", folderLogic: "PREFIX", masterLanguage: "D" });
  });

  it("kaputt oder böse → null, ungültiger Startordner → Vorgabe", () => {
    expect(parseDotAbapgit("<kaputt")).toBeNull();
    expect(parseDotAbapgit('<!DOCTYPE x [<!ENTITY a "b">]><x/>')).toBeNull();
    expect(parseDotAbapgit("<a/>")).toBeNull();
    expect(normalizeStartingFolder("/src/sub/")).toBe("src/sub");
    expect(normalizeStartingFolder("/../etc/")).toBeNull();
    expect(normalizeStartingFolder("")).toBe("");
  });

  it("Name des Wurzelpakets nur, wenn package.devc.xml ihn ausdrücklich nennt", () => {
    const devc = (inner: string) => `<asx:abap xmlns:asx="x"><asx:values><DEVC>${inner}</DEVC></asx:values></asx:abap>`;
    expect(packageNameFromDevc(devc("<CTEXT>Text</CTEXT>"))).toBeNull();
    expect(packageNameFromDevc(devc("<DEVCLASS>zdemo_root</DEVCLASS>"))).toBe("ZDEMO_ROOT");
    expect(packageNameFromDevc(devc("<DEVCLASS>nicht gültig!</DEVCLASS>"))).toBeNull();
  });
});

describe("Ordnerlogik", () => {
  it("PREFIX: Unterpaket = Elternpaket_Ordner, Wurzelname unbekannt → relativ", () => {
    const s = settings("PREFIX");
    expect(derivePackageName(s, "src")).toEqual({ name: "(Wurzelpaket)", kind: "root" });
    expect(derivePackageName(s, "src/bar")).toEqual({ name: "…_BAR", kind: "relative" });
    expect(derivePackageName(s, "src/bar/qux")).toEqual({ name: "…_BAR_QUX", kind: "relative" });
    // Mit bekanntem Wurzelnamen (Beispiel der abapGit-Doku): ZFOO → ZFOO_BAR → ZFOO_BAR_QUX.
    expect(derivePackageName(s, "src/bar/qux", "ZFOO")).toEqual({ name: "ZFOO_BAR_QUX", kind: "exact" });
    expect(derivePackageName(s, "src", "ZFOO")).toEqual({ name: "ZFOO", kind: "exact" });
    // Namensraum-Wurzel: /DMO/FLIGHT → /DMO/FLIGHT_REUSE
    expect(derivePackageName(s, "src/reuse", "/DMO/FLIGHT").name).toBe("/DMO/FLIGHT_REUSE");
  });

  it("FULL: Ordner = Paketname, # → / (Namensraum), lokales Wurzelpaket mit $", () => {
    const s = settings("FULL");
    expect(derivePackageName(s, "src/zsomething/zhello")).toEqual({ name: "ZHELLO", kind: "exact" });
    expect(derivePackageName(s, "src/#dmo#flight")).toEqual({ name: "/DMO/FLIGHT", kind: "exact" });
    expect(derivePackageName(s, "src")).toEqual({ name: "(Wurzelpaket)", kind: "root" });
    expect(derivePackageName(s, "src/zsub", "$ZLOCAL").name).toBe("$ZSUB");
  });

  it("MIXED: Unterpaket = Wurzelpaket_Ordner auf jeder Ebene", () => {
    const s = settings("MIXED");
    expect(derivePackageName(s, "src/zfoo/zbar/zsub_pack_with_long_name", "ZBASE")).toEqual({ name: "ZBASE_ZSUB_PACK_WITH_LONG_NAME", kind: "exact" });
    expect(derivePackageName(s, "src/zfoo/zbar")).toEqual({ name: "…_ZBAR", kind: "relative" });
  });

  it("ohne .abapgit.xml, unbekannte Logik, außerhalb des Startordners: Ordner", () => {
    expect(derivePackageName(null, "src/core")).toEqual({ name: "core", kind: "folder" });
    expect(derivePackageName(settings("SONDER"), "src/core")).toEqual({ name: "core", kind: "folder" });
    expect(derivePackageName(settings("PREFIX"), "tools/x")).toEqual({ name: "tools/x", kind: "folder" });
    // Startordner "/" = Wurzel des Repos.
    expect(derivePackageName(settings("PREFIX", ""), "core")).toEqual({ name: "…_CORE", kind: "relative" });
  });
});

describe("Paketbaum", () => {
  const files = (logic: "PREFIX" | "FULL") => Object.keys(deepAbapProject(logic)).map((path) => ({ path, oid: "0".repeat(40), size: 1 }));
  const tree = (logic: "PREFIX" | "FULL") => {
    const grouped = groupAbapObjects(files(logic));
    return buildPackageTree(
      grouped.map((p) => ({ folder: p.folder, objects: p.groups.filter((g) => g.type !== "devc").reduce((n, g) => n + g.objects.length, 0), description: p.groups.some((g) => g.type === "devc") ? "x" : null })),
      parseDotAbapgit(deepAbapProject(logic)[".abapgit.xml"]),
    );
  };

  it("PREFIX, 5 Ebenen: Zwischenknoten ohne Objekte, Zählung direkt und gesamt", () => {
    const t = tree("PREFIX");
    expect(t.map((n) => [n.name, n.depth, n.direct, n.total])).toEqual([
      ["(Wurzelpaket)", 0, 1, 6],
      ["…_CORE", 1, 2, 5],
      ["…_CORE_MODEL", 2, 1, 3],
      ["…_CORE_MODEL_DB", 3, 0, 2],
      ["…_CORE_MODEL_DB_TAB", 4, 1, 2],
      ["…_CORE_MODEL_DB_TAB_ALT", 5, 1, 1],
    ]);
    expect(t[3]).toMatchObject({ folder: "src/core/model/db", description: null, parent: "src/core/model", children: ["src/core/model/db/tab"] });
    expect(packagePath(t, "src/core/model/db/tab/alt").map((n) => n.name)).toEqual(["(Wurzelpaket)", "…_CORE", "…_CORE_MODEL", "…_CORE_MODEL_DB", "…_CORE_MODEL_DB_TAB", "…_CORE_MODEL_DB_TAB_ALT"]);
  });

  it("FULL mit Namensraum-Ordnern: echte Namen", () => {
    expect(tree("FULL").map((n) => [n.name, n.nameKind, n.total])).toEqual([
      ["(Wurzelpaket)", "root", 6],
      ["ZDEMO_CORE", "exact", 5],
      ["ZDEMO_CORE_MODEL", "exact", 3],
      ["/ZDEMO/DB", "exact", 2],
      ["/ZDEMO/TAB", "exact", 2],
      ["ZDEMO_ALT", "exact", 1],
    ]);
  });

  it("ohne .abapgit.xml: ab dem gemeinsamen Ordner, Ordnernamen", () => {
    const t = buildPackageTree(
      [
        { folder: "abap/src/a", objects: 2 },
        { folder: "abap/src/b/c", objects: 1 },
      ],
      null,
    );
    expect(t.map((n) => [n.folder, n.name, n.nameKind, n.total])).toEqual([
      ["abap/src", "src", "folder", 3],
      ["abap/src/a", "a", "folder", 2],
      ["abap/src/b", "b", "folder", 1],
      ["abap/src/b/c", "c", "folder", 1],
    ]);
    expect(commonFolder(["x/y", "x/z/w"])).toBe("x");
    expect(commonFolder(["", "x"])).toBe("");
  });

  it("Ordner außerhalb des Startordners hängen nicht im Baum des Startordners", () => {
    const t = buildPackageTree(
      [
        { folder: "src", objects: 1 },
        { folder: "test/sub", objects: 1 },
      ],
      settings("PREFIX"),
    );
    expect(t.map((n) => [n.folder, n.name, n.parent])).toEqual([
      ["src", "(Wurzelpaket)", null],
      ["test/sub", "test/sub", null],
    ]);
  });

  it("großer Baum: 2000 Pakete in 10 Ebenen schnell und korrekt gezählt", () => {
    const input = [];
    for (let i = 0; i < 200; i++) for (let d = 1; d <= 10; d++) input.push({ folder: `src/${Array.from({ length: d }, (_, k) => `p${i}x${k}`).join("/")}`, objects: 1 });
    const started = performance.now();
    const t = buildPackageTree(input, settings("PREFIX"));
    expect(performance.now() - started).toBeLessThan(1000);
    expect(t[0]).toMatchObject({ folder: "src", total: 2000 });
    expect(t).toHaveLength(2001);
  });

  it("Brotkrume vom Startordner, Sprungmarken eindeutig", () => {
    expect(packageCrumbs(settings("FULL"), "src/zdemo_core/#zdemo#db").map((c) => c.name)).toEqual(["(Wurzelpaket)", "ZDEMO_CORE", "/ZDEMO/DB"]);
    expect(packageCrumbs(null, "src/core").map((c) => c.name)).toEqual(["src", "core"]);
    expect(packageCrumbs(settings("PREFIX"), "tools").map((c) => [c.name, c.nameKind])).toEqual([["tools", "folder"]]);
    expect(packageAnchor("src/#a#b")).not.toBe(packageAnchor("src/_a_b"));
    expect(packageAnchor("src/a b")).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("Ordnerstatistik für die Import-Zusammenfassung", () => {
    expect(folderStats(Object.keys(deepAbapProject("PREFIX")))).toEqual({ folders: 6, maxDepth: 6 });
    expect(folderStats(["a.txt"])).toEqual({ folders: 0, maxDepth: 0 });
  });
});

describe("PO-Leser", () => {
  it("liest Kopf, Einträge, mehrzeilige Strings, Escapes, Kontext und Fundstellen", () => {
    const r = parsePo(deepAbapProject()["src/core/zcl_zdemo_kern.clas.i18n.de.po"]);
    expect(r).toEqual({
      ok: true,
      language: "de",
      truncated: false,
      entries: [
        { context: null, references: ["I/001, maxlen=20"], original: "Hello", translation: "Hallo", fuzzy: false },
        { context: null, references: ["I/002, maxlen=40"], original: "Two lines", translation: 'Zwei "Zeilen"', fuzzy: false },
      ],
    });
    const more = parsePo('#, fuzzy\nmsgctxt "Menü"\nmsgid "File\\n"\nmsgstr ""\n"Datei\\t\\101"\n\nmsgid "one"\nmsgid_plural "many"\nmsgstr[0] "eins"\nmsgstr[1] "viele"\n"x"\n#~ msgid "alt"\n');
    expect(more.ok && more.entries).toEqual([
      { context: "Menü", references: [], original: "File\n", translation: "Datei\tA", fuzzy: true },
      { context: null, references: [], original: "one", translation: "eins", fuzzy: false },
    ]);
  });

  it("fehlerhafte Dateien → Fehler statt Absturz, Grenzen", () => {
    expect(parsePo('msgid "a"\n').ok).toBe(false);
    expect(parsePo('msgid "a\nmsgstr "b"').ok).toBe(false);
    expect(parsePo('msgid "a" x\nmsgstr "b"').ok).toBe(false);
    expect(parsePo('"lose"\n').ok).toBe(false);
    expect(parsePo('msgid "a\\q"\nmsgstr "b"').ok).toBe(false);
    expect(parsePo("").ok).toBe(false);
    expect(parsePo("x\n".repeat(PO_MAX_LINES + 1))).toEqual({ ok: false, error: "Datei hat zu viele Zeilen." });
    const r = parsePo("Hallo Welt");
    expect(!r.ok && r.error).toContain("Zeile 1");
  });
});

describe("CDS-Basisinfo", () => {
  it("bekannte Listen und einfache Werte, sonst formatiertes JSON", () => {
    const r = parseBaseinfo(deepAbapProject()["src/core/model/zi_zdemo_auftrag.ddls.baseinfo"]);
    expect(r.ok && r.lists.map((l) => [l.key, l.items])).toEqual([
      ["FROM", ["ZDEMO_AUFTRAG"]],
      ["ASSOCIATED", ["ZI_ZDEMO_KUNDE"]],
      ["BASE", []],
      ["ANNO_REF", []],
      ["SCALAR_FUNCTION", []],
    ]);
    expect(r.ok && r.values).toEqual([["VERSION", "0"]]);
    const other = parseBaseinfo('{"x":{"y":[1,2]}}');
    expect(other.ok && other.lists).toEqual([]);
    expect(other.ok && other.pretty).toContain('"y": [');
    expect(parseBaseinfo("{kaputt").ok).toBe(false);
    expect(parseBaseinfo(" ".repeat(600 * 1024)).ok).toBe(false);
  });
});
