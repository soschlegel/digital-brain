/**
 * Kleines, erfundenes abapGit-Projekt für Tests (Vitest und E2E): Paket,
 * Klasse mit Testklassen, Interface, Tabelle, Datenelement und
 * Funktionsgruppe. `zweiteFassung` ändert eine Methode (für den erneuten
 * Import) und entfernt das Interface.
 */
import yazl from "yazl";

function xml(serializer: string, values: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="${serializer}" serializer_version="v1.0.0">
 <asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">
  <asx:values>
${values}
  </asx:values>
 </asx:abap>
</abapGit>
`;
}

export function demoAbapProject(opts: { zweiteFassung?: boolean } = {}): Record<string, string> {
  const files: Record<string, string> = {
    ".abapgit.xml": xml("LCL_OBJECT_DEVC", "   <DATA><MASTER_LANGUAGE>D</MASTER_LANGUAGE><STARTING_FOLDER>/src/</STARTING_FOLDER><FOLDER_LOGIC>PREFIX</FOLDER_LOGIC></DATA>"),
    "src/package.devc.xml": xml("LCL_OBJECT_DEVC", "   <DEVC><CTEXT>Demo-Rechner</CTEXT></DEVC>"),
    "src/zcl_demo_rechner.clas.abap": [
      "CLASS zcl_demo_rechner DEFINITION PUBLIC FINAL CREATE PUBLIC.",
      "  PUBLIC SECTION.",
      "    INTERFACES zif_demo_rechner.",
      "ENDCLASS.",
      "",
      "CLASS zcl_demo_rechner IMPLEMENTATION.",
      "  METHOD zif_demo_rechner~addieren.",
      opts.zweiteFassung ? "    rv_summe = iv_a + iv_b + 0. \" zweite Fassung" : "    rv_summe = iv_a + iv_b.",
      "  ENDMETHOD.",
      "ENDCLASS.",
      "",
    ].join("\n"),
    "src/zcl_demo_rechner.clas.testclasses.abap": [
      "CLASS ltc_rechner DEFINITION FINAL FOR TESTING DURATION SHORT RISK LEVEL HARMLESS.",
      "  PRIVATE SECTION.",
      "    METHODS addiert FOR TESTING.",
      "ENDCLASS.",
      "",
      "CLASS ltc_rechner IMPLEMENTATION.",
      "  METHOD addiert.",
      "    cl_abap_unit_assert=>assert_equals( act = NEW zcl_demo_rechner( )->zif_demo_rechner~addieren( iv_a = 1 iv_b = 2 ) exp = 3 ).",
      "  ENDMETHOD.",
      "ENDCLASS.",
      "",
    ].join("\n"),
    "src/zcl_demo_rechner.clas.xml": xml(
      "LCL_OBJECT_CLAS",
      "   <VSEOCLASS><CLSNAME>ZCL_DEMO_RECHNER</CLSNAME><LANGU>D</LANGU><DESCRIPT>Einfacher Demo-Rechner</DESCRIPT><STATE>1</STATE><CLSCCINCL>X</CLSCCINCL><FIXPT>X</FIXPT><UNICODE>X</UNICODE><WITH_UNIT_TESTS>X</WITH_UNIT_TESTS><CLSFINAL>X</CLSFINAL><EXPOSURE>2</EXPOSURE></VSEOCLASS>",
    ),
    "src/zif_demo_rechner.intf.abap": [
      "INTERFACE zif_demo_rechner PUBLIC.",
      "  METHODS addieren IMPORTING iv_a TYPE i iv_b TYPE i RETURNING VALUE(rv_summe) TYPE i.",
      "ENDINTERFACE.",
      "",
    ].join("\n"),
    "src/zif_demo_rechner.intf.xml": xml("LCL_OBJECT_INTF", "   <VSEOINTERF><CLSNAME>ZIF_DEMO_RECHNER</CLSNAME><DESCRIPT>Schnittstelle des Rechners</DESCRIPT></VSEOINTERF>"),
    "src/ddic/package.devc.xml": xml("LCL_OBJECT_DEVC", "   <DEVC><CTEXT>Dictionary-Objekte</CTEXT></DEVC>"),
    "src/ddic/zdemo_rechnung.tabl.xml": xml(
      "LCL_OBJECT_TABL",
      `   <DD02V><TABNAME>ZDEMO_RECHNUNG</TABNAME><DDTEXT>Demo-Rechnungen</DDTEXT><TABCLASS>TRANSP</TABCLASS><CONTFLAG>A</CONTFLAG></DD02V>
   <DD03P_TABLE>
    <DD03P><FIELDNAME>MANDT</FIELDNAME><KEYFLAG>X</KEYFLAG><ROLLNAME>MANDT</ROLLNAME></DD03P>
    <DD03P><FIELDNAME>NUMMER</FIELDNAME><KEYFLAG>X</KEYFLAG><ROLLNAME>ZDEMO_NUMMER</ROLLNAME></DD03P>
    <DD03P><FIELDNAME>BETRAG</FIELDNAME><DATATYPE>CURR</DATATYPE><LENG>000015</LENG><DECIMALS>000002</DECIMALS><DDTEXT>Betrag</DDTEXT></DD03P>
   </DD03P_TABLE>`,
    ),
    "src/ddic/zdemo_nummer.dtel.xml": xml("LCL_OBJECT_DTEL", "   <DD04V><ROLLNAME>ZDEMO_NUMMER</ROLLNAME><DDTEXT>Rechnungsnummer</DDTEXT><DATATYPE>NUMC</DATATYPE><LENG>000010</LENG></DD04V>"),
    "src/zfg_demo.fugr.saplzfg_demo.abap": "INCLUDE lzfg_demotop.\nINCLUDE lzfg_demouxx.\n",
    "src/zfg_demo.fugr.lzfg_demotop.abap": "FUNCTION-POOL zfg_demo.\n",
    "src/zfg_demo.fugr.z_demo_verdoppeln.abap": "FUNCTION z_demo_verdoppeln.\n  ev_wert = iv_wert * 2.\nENDFUNCTION.\n",
    "src/zfg_demo.fugr.xml": xml(
      "LCL_OBJECT_FUGR",
      "   <AREAT>Demo-Funktionen</AREAT><INCLUDES><SOBJ_NAME>LZFG_DEMOTOP</SOBJ_NAME><SOBJ_NAME>SAPLZFG_DEMO</SOBJ_NAME></INCLUDES><FUNCTIONS><item><FUNCNAME>Z_DEMO_VERDOPPELN</FUNCNAME><SHORT_TEXT>Verdoppelt einen Wert</SHORT_TEXT></item></FUNCTIONS>",
    ),
  };
  if (opts.zweiteFassung) {
    delete files["src/zif_demo_rechner.intf.abap"];
    delete files["src/zif_demo_rechner.intf.xml"];
  }
  return files;
}

/**
 * Erfundenes abapGit-Projekt mit tiefer Paketstruktur (5 Ebenen unter dem
 * Startordner), Namensraum-Objekt bzw. -Ordner (`#zdemo#…`), Übersetzung
 * (`.po`) und CDS-Basisinfo. Ordner je Ordnerlogik:
 * - PREFIX: src/core/model/db/tab/alt (Pakete …_CORE … …_CORE_MODEL_DB_TAB_ALT)
 * - FULL:   src/zdemo_core/zdemo_core_model/#zdemo#db/#zdemo#tab/zdemo_alt
 * `db` hat weder Paketdatei noch Objekte (reiner Zwischenknoten).
 */
export function deepAbapProject(logic: "PREFIX" | "FULL" = "PREFIX"): Record<string, string> {
  const dirs =
    logic === "PREFIX"
      ? ["src", "src/core", "src/core/model", "src/core/model/db", "src/core/model/db/tab", "src/core/model/db/tab/alt"]
      : ["src", "src/zdemo_core", "src/zdemo_core/zdemo_core_model", "src/zdemo_core/zdemo_core_model/#zdemo#db", "src/zdemo_core/zdemo_core_model/#zdemo#db/#zdemo#tab", "src/zdemo_core/zdemo_core_model/#zdemo#db/#zdemo#tab/zdemo_alt"];
  const [root, core, model, , tab, alt] = dirs;
  const devc = (text: string) => xml("LCL_OBJECT_DEVC", `   <DEVC><CTEXT>${text}</CTEXT></DEVC>`);
  const clas = (name: string, text: string) => xml("LCL_OBJECT_CLAS", `   <VSEOCLASS><CLSNAME>${name}</CLSNAME><LANGU>E</LANGU><DESCRIPT>${text}</DESCRIPT><EXPOSURE>2</EXPOSURE></VSEOCLASS>`);
  const dot = `<?xml version="1.0" encoding="utf-8"?>
<asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">
 <asx:values>
  <DATA>
   <MASTER_LANGUAGE>E</MASTER_LANGUAGE>
   <I18N_LANGUAGES>
    <item>DE</item>
   </I18N_LANGUAGES>
   <STARTING_FOLDER>/src/</STARTING_FOLDER>
   <FOLDER_LOGIC>${logic}</FOLDER_LOGIC>
  </DATA>
 </asx:values>
</asx:abap>
`;
  return {
    ".abapgit.xml": dot,
    "README.md": "# Tiefes Demo-Projekt\n",
    [`${root}/package.devc.xml`]: devc("Tiefes Demo-Projekt"),
    [`${root}/zdemo_start.prog.abap`]: "REPORT zdemo_start.\nWRITE 'Start'.\n",
    [`${root}/zdemo_start.prog.xml`]: xml("LCL_OBJECT_PROG", "   <PROGDIR><NAME>ZDEMO_START</NAME><SUBC>1</SUBC></PROGDIR><TPOOL><item><ID>R</ID><ENTRY>Startprogramm</ENTRY></item></TPOOL>"),
    [`${core}/package.devc.xml`]: devc("Kern"),
    [`${core}/zcl_zdemo_kern.clas.abap`]: "CLASS zcl_zdemo_kern DEFINITION PUBLIC CREATE PUBLIC.\n  PUBLIC SECTION.\n    METHODS gruss RETURNING VALUE(rv) TYPE string.\nENDCLASS.\n\nCLASS zcl_zdemo_kern IMPLEMENTATION.\n  METHOD gruss.\n    rv = TEXT-001.\n  ENDMETHOD.\nENDCLASS.\n",
    [`${core}/zcl_zdemo_kern.clas.xml`]: clas("ZCL_ZDEMO_KERN", "Kernklasse"),
    [`${core}/zcl_zdemo_kern.clas.i18n.de.po`]: [
      'msgid ""',
      'msgstr ""',
      '"Content-Type: text/plain; charset=UTF-8\\n"',
      '"Language: de\\n"',
      "",
      "#: I/001, maxlen=20",
      'msgid "Hello"',
      'msgstr "Hallo"',
      "",
      "#: I/002, maxlen=40",
      'msgid "Two "',
      '"lines"',
      'msgstr "Zwei \\"Zeilen\\""',
      "",
    ].join("\n"),
    [`${core}/#zdemo#cl_helfer.clas.abap`]: "CLASS /zdemo/cl_helfer DEFINITION PUBLIC CREATE PUBLIC.\nENDCLASS.\nCLASS /zdemo/cl_helfer IMPLEMENTATION.\nENDCLASS.\n",
    [`${core}/#zdemo#cl_helfer.clas.xml`]: clas("/ZDEMO/CL_HELFER", "Helfer im Namensraum"),
    [`${model}/package.devc.xml`]: devc("Datenmodell"),
    [`${model}/zi_zdemo_auftrag.ddls.asddls`]: "@EndUserText.label: 'Auftrag'\ndefine view entity ZI_ZDEMO_AUFTRAG as select from zdemo_auftrag\n  association [0..1] to ZI_ZDEMO_KUNDE as _Kunde on _Kunde.id = $projection.kunde\n{\n  key nummer,\n  kunde,\n  _Kunde\n}\n",
    [`${model}/zi_zdemo_auftrag.ddls.xml`]: xml("LCL_OBJECT_DDLS", "   <DDLS><DDLNAME>ZI_ZDEMO_AUFTRAG</DDLNAME><DDTEXT>Auftrag (CDS)</DDTEXT></DDLS>"),
    [`${model}/zi_zdemo_auftrag.ddls.baseinfo`]: JSON.stringify({ BASEINFO: { FROM: ["ZDEMO_AUFTRAG"], ASSOCIATED: ["ZI_ZDEMO_KUNDE"], BASE: [], ANNO_REF: [], SCALAR_FUNCTION: [], VERSION: 0, ANNOREF_EVALUATION_ERROR: "" } }, null, 2),
    [`${tab}/package.devc.xml`]: devc("Tabellen"),
    [`${tab}/zdemo_auftrag.tabl.xml`]: xml(
      "LCL_OBJECT_TABL",
      "   <DD02V><TABNAME>ZDEMO_AUFTRAG</TABNAME><DDTEXT>Aufträge</DDTEXT><TABCLASS>TRANSP</TABCLASS></DD02V><DD03P_TABLE><DD03P><FIELDNAME>NUMMER</FIELDNAME><KEYFLAG>X</KEYFLAG><DATATYPE>NUMC</DATATYPE><LENG>000010</LENG></DD03P></DD03P_TABLE>",
    ),
    [`${alt}/package.devc.xml`]: devc("Altbestand"),
    [`${alt}/zcl_zdemo_tief.clas.abap`]: "CLASS zcl_zdemo_tief DEFINITION PUBLIC FINAL CREATE PUBLIC.\nENDCLASS.\nCLASS zcl_zdemo_tief IMPLEMENTATION.\nENDCLASS.\n",
    [`${alt}/zcl_zdemo_tief.clas.xml`]: clas("ZCL_ZDEMO_TIEF", "Ganz unten in Ebene fünf"),
  };
}

/** ZIP mit yazl (Deflate), optional alles in einem Wurzelordner (wie GitHub-ZIPs). */
export function zipFiles(files: Record<string, string | Buffer>, opts: { rootFolder?: string } = {}): Promise<Buffer> {
  const zip = new yazl.ZipFile();
  for (const [name, data] of Object.entries(files)) {
    zip.addBuffer(Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8"), opts.rootFolder ? `${opts.rootFolder}/${name}` : name);
  }
  zip.end();
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    zip.outputStream.on("data", (c: Buffer) => chunks.push(c));
    zip.outputStream.on("end", () => resolve(Buffer.concat(chunks)));
    zip.outputStream.on("error", reject);
  });
}
