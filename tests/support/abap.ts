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
