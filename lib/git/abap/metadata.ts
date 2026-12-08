/**
 * Eckdaten aus den abapGit-Metadaten (`<name>.<typ>.xml`) — rein.
 * Liest nur, was ohne SAP-Wissen lesbar ist: Beschreibung, bei Tabellen/
 * Strukturen die Felder, bei Datenelement/Domäne Typ und Länge, bei
 * Nachrichtenklassen die Nachrichten. Unbekanntes bleibt weg; ein kaputtes
 * XML liefert nur leere Eckdaten (die Rohdatei bleibt sichtbar).
 */
import { child, childText, findFirst, parseXml, type XmlElement } from "./xml";

export type AbapTable = { title: string; columns: string[]; rows: string[][] };

export type AbapMetadata = {
  description: string | null;
  /** Kurze Eckdaten als Bezeichnung → Wert. */
  facts: Array<[string, string]>;
  /** Tabellen wie Felder, Festwerte, Nachrichten. */
  tables: AbapTable[];
  /** Funktionsbausteine einer Funktionsgruppe (klein, wie im Dateinamen) mit Kurztext. */
  functions: Array<{ name: string; text: string }>;
};

const EMPTY: AbapMetadata = { description: null, facts: [], tables: [], functions: [] };

/** Zeilen-Höchstzahl je Tabelle (große Tabellen/Nachrichtenklassen). */
const MAX_ROWS = 500;

const DESCRIPTION_TAGS = ["DESCRIPT", "DDTEXT", "CTEXT", "STEXT", "TTEXT", "AREAT", "TEXT", "SHORTTEXT"];

const TABCLASS: Record<string, string> = {
  TRANSP: "transparente Tabelle",
  INTTAB: "Struktur",
  APPEND: "Append-Struktur",
  CLUSTER: "Clustertabelle",
  POOL: "Pooltabelle",
  VIEW: "View",
};

const PROG_KIND: Record<string, string> = {
  "1": "ausführbares Programm",
  I: "Include",
  M: "Modulpool",
  S: "Subroutinen-Pool",
  K: "Klassen-Pool",
  F: "Funktionsgruppe",
  J: "Interface-Pool",
  T: "Typgruppe",
};

function values(doc: XmlElement): XmlElement | null {
  return findFirst(doc, ["asx:values"]);
}

function trimZeros(v: string): string {
  return /^0+\d/.test(v) ? v.replace(/^0+(?=\d)/, "") : v;
}

function typeText(dataType: string, length: string, decimals: string): string {
  if (!dataType) return "";
  const len = trimZeros(length);
  const dec = trimZeros(decimals);
  if (!len || len === "0") return dataType;
  return dec && dec !== "0" ? `${dataType}(${len},${dec})` : `${dataType}(${len})`;
}

function rowsOf(list: XmlElement | null, itemName: string): XmlElement[] {
  if (!list) return [];
  return list.children.filter((c) => c.name === itemName || c.name === "item").slice(0, MAX_ROWS);
}

/** Eckdaten aus dem XML eines Objekts; `type` ist das Kürzel (klein). */
export function abapMetadata(type: string, xml: string): AbapMetadata {
  let doc: XmlElement;
  try {
    doc = parseXml(xml);
  } catch {
    return EMPTY;
  }
  const v = values(doc);
  if (!v) return EMPTY;
  const meta: AbapMetadata = { description: null, facts: [], tables: [], functions: [] };
  const fact = (label: string, value: string) => {
    if (value) meta.facts.push([label, value]);
  };

  switch (type) {
    case "clas": {
      const c = child(v, "VSEOCLASS");
      meta.description = childText(c, "DESCRIPT") || null;
      if (childText(c, "CLSFINAL") === "X") fact("Final", "ja");
      if (childText(c, "CLSABSTRCT") === "X") fact("Abstrakt", "ja");
      const exposure = childText(c, "EXPOSURE");
      if (exposure) fact("Instanziierung", exposure === "0" ? "privat" : exposure === "1" ? "geschützt" : exposure === "2" ? "öffentlich" : exposure);
      if (childText(c, "CATEGORY") === "05") fact("Kategorie", "Testklasse");
      else if (childText(c, "CATEGORY") === "40") fact("Kategorie", "Ausnahmeklasse");
      break;
    }
    case "intf":
      meta.description = childText(child(v, "VSEOINTERF"), "DESCRIPT") || null;
      break;
    case "prog": {
      const dir = child(v, "PROGDIR");
      const kind = childText(dir, "SUBC");
      fact("Art", PROG_KIND[kind] ?? kind);
      const title = rowsOf(child(v, "TPOOL"), "item").find((i) => childText(i, "ID") === "R");
      meta.description = (title && childText(title, "ENTRY")) || null;
      break;
    }
    case "fugr": {
      meta.description = childText(v, "AREAT") || null;
      for (const f of rowsOf(child(v, "FUNCTIONS"), "item")) {
        const name = childText(f, "FUNCNAME");
        if (name) meta.functions.push({ name: name.toLowerCase().replace(/\//g, "#"), text: childText(f, "SHORT_TEXT") });
      }
      if (meta.functions.length) {
        meta.tables.push({
          title: "Funktionsbausteine",
          columns: ["Name", "Kurztext"],
          rows: meta.functions.map((f) => [f.name.replace(/#/g, "/").toUpperCase(), f.text]),
        });
      }
      break;
    }
    case "tabl": {
      const head = child(v, "DD02V");
      meta.description = childText(head, "DDTEXT") || null;
      const cls = childText(head, "TABCLASS");
      fact("Art", TABCLASS[cls] ?? cls);
      fact("Auslieferungsklasse", childText(head, "CONTFLAG"));
      const fields = rowsOf(child(v, "DD03P_TABLE"), "DD03P");
      if (fields.length) {
        meta.tables.push({
          title: "Felder",
          columns: ["Feld", "Schlüssel", "Datenelement / Include", "Datentyp", "Beschreibung"],
          rows: fields.map((f) => {
            return [
              childText(f, "FIELDNAME"),
              childText(f, "KEYFLAG") === "X" ? "ja" : "",
              // Datenelement bzw. bei .INCLUDE die eingebundene Struktur.
              childText(f, "ROLLNAME") || childText(f, "PRECFIELD"),
              typeText(childText(f, "DATATYPE"), childText(f, "LENG"), childText(f, "DECIMALS")),
              childText(f, "DDTEXT"),
            ];
          }),
        });
      }
      break;
    }
    case "dtel": {
      const d = child(v, "DD04V");
      meta.description = childText(d, "DDTEXT") || null;
      fact("Domäne", childText(d, "DOMNAME"));
      fact("Datentyp", typeText(childText(d, "DATATYPE"), childText(d, "LENG"), childText(d, "DECIMALS")));
      const refKind = childText(d, "REFKIND");
      if (refKind === "R") fact("Referenz auf", childText(d, "DOMNAME") || childText(d, "ROLLNAME"));
      fact("Feldbezeichner kurz", childText(d, "SCRTEXT_S"));
      fact("Feldbezeichner mittel", childText(d, "SCRTEXT_M"));
      fact("Feldbezeichner lang", childText(d, "SCRTEXT_L"));
      fact("Überschrift", childText(d, "REPTEXT"));
      break;
    }
    case "doma": {
      const d = child(v, "DD01V");
      meta.description = childText(d, "DDTEXT") || null;
      fact("Datentyp", typeText(childText(d, "DATATYPE"), childText(d, "LENG"), childText(d, "DECIMALS")));
      fact("Ausgabelänge", trimZeros(childText(d, "OUTPUTLEN")));
      if (childText(d, "LOWERCASE") === "X") fact("Kleinbuchstaben", "ja");
      if (childText(d, "SIGNFLAG") === "X") fact("Vorzeichen", "ja");
      fact("Wertetabelle", childText(d, "ENTITYTAB"));
      const vals = rowsOf(child(v, "DD07V_TAB"), "DD07V");
      if (vals.length) {
        meta.tables.push({
          title: "Festwerte",
          columns: ["Wert", "bis", "Beschreibung"],
          rows: vals.map((x) => [childText(x, "DOMVALUE_L"), childText(x, "DOMVALUE_H"), childText(x, "DDTEXT")]),
        });
      }
      break;
    }
    case "ttyp": {
      const t = child(v, "DD40V");
      meta.description = childText(t, "DDTEXT") || null;
      fact("Zeilentyp", childText(t, "ROWTYPE"));
      const access = childText(t, "ACCESSMODE");
      fact("Zugriff", access === "T" ? "Standard" : access === "S" ? "sortiert" : access === "H" ? "Hash" : access);
      break;
    }
    case "msag": {
      meta.description = childText(child(v, "T100A"), "STEXT") || null;
      const msgs = rowsOf(child(v, "T100"), "T100");
      if (msgs.length) {
        meta.tables.push({ title: "Nachrichten", columns: ["Nr.", "Text"], rows: msgs.map((m) => [childText(m, "MSGNR"), childText(m, "TEXT")]) });
      }
      break;
    }
    case "tran": {
      meta.description = childText(child(v, "TSTCT"), "TTEXT") || null;
      fact("Programm", childText(child(v, "TSTC"), "PGMNA"));
      break;
    }
    case "devc":
      meta.description = childText(child(v, "DEVC"), "CTEXT") || null;
      break;
  }
  if (!meta.description) {
    const d = findFirst(v, DESCRIPTION_TAGS);
    meta.description = d?.text.trim() || null;
  }
  return meta;
}

/** Nur die Beschreibung (für die Objektliste). */
export function abapDescription(type: string, xml: string): string | null {
  return abapMetadata(type, xml).description;
}
