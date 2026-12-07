/**
 * ABAP-Ansicht (abapGit): Dateinamen, Erkennung, Gruppierung, Reihenfolge
 * der Teile, XML-Leser (sicher) und Eckdaten aus den Metadaten.
 */
import { describe, expect, it } from "vitest";

import {
  displayAbapName,
  groupAbapObjects,
  looksLikeAbapGit,
  orderAbapParts,
  parseAbapFileName,
  parseObjectKey,
} from "@/lib/git/abap/files";
import { abapMetadata } from "@/lib/git/abap/metadata";
import { parseXml, XmlError } from "@/lib/git/abap/xml";

const f = (path: string) => ({ path, oid: "0".repeat(40), size: 10 });

function abapXml(serializer: string, values: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="${serializer}" serializer_version="v1.0.0">
 <asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">
  <asx:values>
${values}
  </asx:values>
 </asx:abap>
</abapGit>`;
}

describe("abapGit-Dateinamen", () => {
  it("zerlegt Name, Typ, Teil und Endung", () => {
    expect(parseAbapFileName("zcl_demo_rechner.clas.abap")).toEqual({ rawName: "zcl_demo_rechner", type: "clas", part: null, ext: "abap" });
    expect(parseAbapFileName("zcl_demo_rechner.clas.testclasses.abap")).toMatchObject({ part: "testclasses", ext: "abap" });
    expect(parseAbapFileName("zfg_demo.fugr.lzfg_demotop.abap")).toMatchObject({ type: "fugr", part: "lzfg_demotop" });
    expect(parseAbapFileName("zi_demo_auftrag.ddls.asddls")).toMatchObject({ type: "ddls", ext: "asddls" });
    expect(parseAbapFileName("package.devc.xml")).toMatchObject({ type: "devc", ext: "xml" });
    expect(parseAbapFileName("#dmo#cl_demo.clas.abap")).toMatchObject({ rawName: "#dmo#cl_demo" });
    expect(parseAbapFileName("README.md")).toBeNull();
    expect(parseAbapFileName(".abapgit.xml")).toBeNull();
  });

  it("zeigt Namen wie im SAP-System (Namensraum, Großschreibung)", () => {
    expect(displayAbapName("#dmo#cl_demo")).toBe("/DMO/CL_DEMO");
    expect(displayAbapName("zcl_x%3c")).toBe("ZCL_X<");
  });

  it("erkennt abapGit-Repos", () => {
    expect(looksLikeAbapGit([".abapgit.xml", "README.md"])).toBe(true);
    expect(looksLikeAbapGit(["src/zcl_a.clas.abap", "src/zif_b.intf.abap"])).toBe(true);
    // Eine einzelne passende Datei oder unbekannte Typen genügen nicht.
    expect(looksLikeAbapGit(["src/zcl_a.clas.abap"])).toBe(false);
    expect(looksLikeAbapGit(["a.test.abap", "b.test.abap"])).toBe(false);
    expect(looksLikeAbapGit(["package.json", "src/index.ts"])).toBe(false);
  });

  it("Kennung der Objektseite", () => {
    expect(parseObjectKey("src/sub/zcl_a.clas")).toEqual({ folder: "src/sub", rawName: "zcl_a", type: "clas" });
    expect(parseObjectKey("zcl_a.clas")).toEqual({ folder: "", rawName: "zcl_a", type: "clas" });
    expect(parseObjectKey("src/../x")).toBeNull();
    expect(parseObjectKey("src/zcl_a.clas.abap")).toBeNull();
  });
});

describe("Gruppierung", () => {
  it("Paket → Typ → Objekt, Teile zusammen, Fremdes draußen", () => {
    const pkgs = groupAbapObjects([
      f(".abapgit.xml"),
      f("README.md"),
      f("src/package.devc.xml"),
      f("src/zcl_demo_rechner.clas.abap"),
      f("src/zcl_demo_rechner.clas.testclasses.abap"),
      f("src/zcl_demo_rechner.clas.xml"),
      f("src/zif_demo.intf.abap"),
      f("src/zif_demo.intf.xml"),
      f("src/ztab/zdemo_tab.tabl.xml"),
      f("src/notes.abcd.txt"),
    ]);
    expect(pkgs.map((p) => p.folder)).toEqual(["src", "src/ztab"]);
    const src = pkgs[0];
    expect(src.groups.map((g) => g.type)).toEqual(["devc", "clas", "intf"]);
    const cls = src.groups[1].objects[0];
    expect(cls).toMatchObject({ key: "src/zcl_demo_rechner.clas", name: "ZCL_DEMO_RECHNER", typeLabel: "Klasse", xmlPath: "src/zcl_demo_rechner.clas.xml" });
    expect(cls.files).toHaveLength(3);
    expect(src.groups[0].objects[0].name).toBe("SRC");
    expect(pkgs[1].groups[0]).toMatchObject({ type: "tabl", label: "Tabelle/Struktur" });
  });
});

describe("Teile eines Objekts", () => {
  it("Klasse: Hauptteil, lokale Teile, Makros, Testklassen, XML zuletzt", () => {
    const parts = orderAbapParts({
      rawName: "zcl_a",
      type: "clas",
      files: ["xml", "testclasses.abap", "macros.abap", "locals_imp.abap", "abap", "locals_def.abap"].map((s) => f(`src/zcl_a.clas.${s}`)),
    });
    expect(parts.map((p) => p.title)).toEqual(["Hauptteil", "Lokale Definitionen", "Lokale Implementierungen", "Makros", "Testklassen", "Metadaten (XML)"]);
    expect(parts.at(-1)?.kind).toBe("xml");
  });

  it("Funktionsgruppe: Rahmenprogramm, TOP, UXX, Bausteine, Includes", () => {
    const parts = orderAbapParts(
      {
        rawName: "zfg_demo",
        type: "fugr",
        files: ["lzfg_demof01.abap", "z_demo_addieren.abap", "lzfg_demouxx.abap", "saplzfg_demo.abap", "lzfg_demotop.abap", "xml", "lzfg_demotop.xml"].map((s) => f(`src/zfg_demo.fugr.${s}`)),
      },
      new Set(["z_demo_addieren"]),
    );
    expect(parts.map((p) => p.title)).toEqual([
      "Rahmenprogramm SAPLZFG_DEMO",
      "Globale Daten LZFG_DEMOTOP",
      "Funktionsbaustein-Liste LZFG_DEMOUXX",
      "Funktionsbaustein Z_DEMO_ADDIEREN",
      "Include LZFG_DEMOF01",
      "Metadaten (XML)",
      "Metadaten LZFG_DEMOTOP (XML)",
    ]);
  });

  it("CDS-View: Quelltext vor Basisinfo, Übersetzungen als eigene Teile", () => {
    const parts = orderAbapParts({ rawName: "zi_a", type: "ddls", files: ["xml", "i18n.de.po", "baseinfo", "asddls", "i18n.pt-br.po", "notiz.po"].map((s) => f(`zi_a.ddls.${s}`)) });
    expect(parts.map((p) => [p.title, p.kind, p.language])).toEqual([
      ["CDS-Quelltext", "source", undefined],
      ["Basisinfo", "baseinfo", undefined],
      ["Übersetzung DE", "i18n", "DE"],
      ["Übersetzung PT-BR", "i18n", "PT-BR"],
      ["notiz (.po)", "other", undefined],
      ["Metadaten (XML)", "xml", undefined],
    ]);
  });
});

describe("XML-Leser", () => {
  it("liest Elemente, Attribute, Text, Entitäten und CDATA", () => {
    const doc = parseXml('<?xml version="1.0"?><a x="1 &amp; 2"><!-- k --><b>T&lt;e&#x41;</b><c/><d><![CDATA[<roh>]]></d></a>');
    const a = doc.children[0];
    expect(a.attrs.x).toBe("1 & 2");
    expect(a.children.map((c) => c.name)).toEqual(["b", "c", "d"]);
    expect(a.children[0].text).toBe("T<eA");
    expect(a.children[2].text).toBe("<roh>");
  });

  it("lehnt DOCTYPE/Entitäten ab (kein XXE, keine Entitäten-Bombe)", () => {
    expect(() => parseXml('<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>')).toThrow(XmlError);
    expect(() => parseXml('<!DOCTYPE a [<!ENTITY l "lol">]><a>&l;&l;</a>')).toThrow(XmlError);
    // Unbekannte Entitäten bleiben wörtlich stehen.
    expect(parseXml("<a>&x;</a>").children[0].text).toBe("&x;");
  });

  it("begrenzt Größe und Tiefe, erkennt kaputtes XML", () => {
    expect(() => parseXml("<a>" + "x".repeat(100) + "</a>", { maxBytes: 50 })).toThrow(XmlError);
    expect(() => parseXml("<a>".repeat(100) + "</a>".repeat(100))).toThrow(/verschachtelt/);
    expect(() => parseXml("<a><b></a>")).toThrow(XmlError);
    expect(() => parseXml("<a>")).toThrow(XmlError);
  });
});

describe("Eckdaten aus den Metadaten", () => {
  it("Klasse: Beschreibung und Final", () => {
    const m = abapMetadata("clas", abapXml("LCL_OBJECT_CLAS", "<VSEOCLASS><CLSNAME>ZCL_DEMO_RECHNER</CLSNAME><DESCRIPT>Demo-Rechner</DESCRIPT><EXPOSURE>2</EXPOSURE><CLSFINAL>X</CLSFINAL></VSEOCLASS>"));
    expect(m.description).toBe("Demo-Rechner");
    expect(m.facts).toEqual([
      ["Final", "ja"],
      ["Instanziierung", "öffentlich"],
    ]);
  });

  it("Tabelle: Art und Felder mit Typ", () => {
    const m = abapMetadata(
      "tabl",
      abapXml(
        "LCL_OBJECT_TABL",
        `<DD02V><TABNAME>ZDEMO_TAB</TABNAME><DDTEXT>Demo-Tabelle</DDTEXT><TABCLASS>TRANSP</TABCLASS><CONTFLAG>A</CONTFLAG></DD02V>
         <DD03P_TABLE>
          <DD03P><FIELDNAME>MANDT</FIELDNAME><KEYFLAG>X</KEYFLAG><ROLLNAME>MANDT</ROLLNAME></DD03P>
          <DD03P><FIELDNAME>BETRAG</FIELDNAME><DATATYPE>DEC</DATATYPE><LENG>000015</LENG><DECIMALS>000002</DECIMALS><DDTEXT>Betrag</DDTEXT></DD03P>
         </DD03P_TABLE>`,
      ),
    );
    expect(m.description).toBe("Demo-Tabelle");
    expect(m.facts).toContainEqual(["Art", "transparente Tabelle"]);
    expect(m.tables[0].rows).toEqual([
      ["MANDT", "ja", "MANDT", "", ""],
      ["BETRAG", "", "", "DEC(15,2)", "Betrag"],
    ]);
  });

  it("Datenelement und Domäne: Typ und Länge, Festwerte", () => {
    const d = abapMetadata("dtel", abapXml("LCL_OBJECT_DTEL", "<DD04V><DDTEXT>Menge</DDTEXT><DOMNAME>ZDEMO_MENGE</DOMNAME><DATATYPE>QUAN</DATATYPE><LENG>000013</LENG><DECIMALS>000003</DECIMALS></DD04V>"));
    expect(d.description).toBe("Menge");
    expect(d.facts).toContainEqual(["Datentyp", "QUAN(13,3)"]);
    const dom = abapMetadata(
      "doma",
      abapXml("LCL_OBJECT_DOMA", "<DD01V><DDTEXT>Status</DDTEXT><DATATYPE>CHAR</DATATYPE><LENG>000001</LENG></DD01V><DD07V_TAB><DD07V><DOMVALUE_L>A</DOMVALUE_L><DDTEXT>Aktiv</DDTEXT></DD07V></DD07V_TAB>"),
    );
    expect(dom.facts).toContainEqual(["Datentyp", "CHAR(1)"]);
    expect(dom.tables[0]).toMatchObject({ title: "Festwerte", rows: [["A", "", "Aktiv"]] });
  });

  it("Programm: Titel aus den Textelementen; Funktionsgruppe: Bausteine; Unbekanntes generisch", () => {
    const p = abapMetadata("prog", abapXml("LCL_OBJECT_PROG", "<PROGDIR><NAME>ZDEMO</NAME><SUBC>1</SUBC></PROGDIR><TPOOL><item><ID>R</ID><ENTRY>Demo-Report</ENTRY></item></TPOOL>"));
    expect(p.description).toBe("Demo-Report");
    expect(p.facts).toEqual([["Art", "ausführbares Programm"]]);
    const fg = abapMetadata("fugr", abapXml("LCL_OBJECT_FUGR", "<AREAT>Demo-Bausteine</AREAT><FUNCTIONS><item><FUNCNAME>Z_DEMO_ADDIEREN</FUNCNAME><SHORT_TEXT>Addiert</SHORT_TEXT></item></FUNCTIONS>"));
    expect(fg.description).toBe("Demo-Bausteine");
    expect(fg.functions).toEqual([{ name: "z_demo_addieren", text: "Addiert" }]);
    expect(abapMetadata("zzzz", abapXml("X", "<FOO><DDTEXT>Etwas</DDTEXT></FOO>")).description).toBe("Etwas");
    expect(abapMetadata("clas", "<kaputt").description).toBeNull();
  });
});
