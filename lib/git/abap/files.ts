/**
 * abapGit-Dateien erkennen und zu ABAP-Objekten gruppieren (rein).
 *
 * abapGit legt je Objekt mehrere Dateien `<name>.<typ>[.<teil>].<endung>`
 * in den Ordner seines Pakets, z. B. `zcl_demo_rechner.clas.abap`,
 * `zcl_demo_rechner.clas.testclasses.abap`, `zcl_demo_rechner.clas.xml`.
 * Namensräume stehen als `#ns#` im Namen (`#dmo#cl_x` = `/DMO/CL_X`),
 * seltene Sonderzeichen als `%xx`.
 */
import { i18nLanguageOfPart } from "./i18n";

/** Lesbare Bezeichnungen der häufigen Objekttypen (Kürzel klein wie im Dateinamen). */
export const ABAP_TYPE_LABELS: Readonly<Record<string, string>> = {
  devc: "Paket",
  clas: "Klasse",
  intf: "Interface",
  prog: "Programm",
  fugr: "Funktionsgruppe",
  tabl: "Tabelle/Struktur",
  dtel: "Datenelement",
  doma: "Domäne",
  ttyp: "Tabellentyp",
  ddls: "CDS-View",
  ddlx: "CDS-Metadaten-Erweiterung",
  dcls: "CDS-Zugriffssteuerung",
  bdef: "Verhaltensdefinition",
  srvd: "Service-Definition",
  srvb: "Service-Binding",
  msag: "Nachrichtenklasse",
  tran: "Transaktion",
  shlp: "Suchhilfe",
  view: "View (Dictionary)",
  enqu: "Sperrobjekt",
  type: "Typgruppe",
  xslt: "Transformation",
  sicf: "ICF-Service",
  susc: "Berechtigungsobjektklasse",
  suso: "Berechtigungsobjekt",
  auth: "Berechtigungsfeld",
  nrob: "Nummernkreisobjekt",
  para: "SET/GET-Parameter",
  w3mi: "MIME-Objekt (Web)",
  smim: "MIME-Objekt",
  enho: "Erweiterungsimplementierung",
  enhs: "Erweiterungsspot",
  sxci: "BAdI-Implementierung",
  ssfo: "Smart Form",
  sfpf: "PDF-Formular",
  sfpi: "PDF-Formularschnittstelle",
  otgr: "Objekttyp-Gruppe",
  tobj: "Pflegeobjekt",
  sots: "OTR-Texte",
  styl: "Stil (Smart Forms)",
  cmod: "Erweiterungsprojekt",
  avas: "Klassifizierung",
  chko: "Prüfung (ATC)",
};

/** Reihenfolge der Gruppen in der Liste: Code zuerst, dann Dictionary, dann Rest. */
const TYPE_ORDER = ["devc", "clas", "intf", "prog", "fugr", "ddls", "ddlx", "dcls", "bdef", "srvd", "srvb", "tabl", "ttyp", "dtel", "doma", "view", "shlp", "enqu", "msag", "tran"];

export function abapTypeLabel(type: string): string {
  return ABAP_TYPE_LABELS[type] ?? type.toUpperCase();
}

export function typeRank(type: string): number {
  const i = TYPE_ORDER.indexOf(type);
  return i < 0 ? TYPE_ORDER.length : i;
}

export type AbapFileName = {
  /** Objektname wie im Dateinamen (klein, kodiert). */
  rawName: string;
  /** Objekttyp, vier Zeichen klein, z. B. `clas`. */
  type: string;
  /** Teil zwischen Typ und Endung, z. B. `testclasses`, `lzfg_demotop`; null = Hauptdatei. */
  part: string | null;
  /** Endung, z. B. `abap`, `xml`, `asddls`. */
  ext: string;
};

// Name: alles außer Punkt und Schrägstrich (abapGit kodiert `/` als `#`).
const FILE_RE = /^([^./\\]+)\.([a-z0-9]{4})(?:\.([^/\\]+))?\.([a-z0-9_]{2,12})$/;

/** Zerlegt einen Dateinamen (ohne Ordner) nach dem abapGit-Muster; null = kein abapGit-Name. */
export function parseAbapFileName(fileName: string): AbapFileName | null {
  const m = FILE_RE.exec(fileName);
  if (!m) return null;
  return { rawName: m[1], type: m[2], part: m[3] ?? null, ext: m[4] };
}

/** `#dmo#cl_x` → `/DMO/CL_X`, `%3c` → `<`; Großschreibung wie im SAP-System. */
export function displayAbapName(rawName: string): string {
  let s = rawName.replace(/#/g, "/");
  s = s.replace(/%([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  return s.toUpperCase();
}

/** Endungen, an denen man eine abapGit-Datei sicher erkennt (für die Erkennung ohne `.abapgit.xml`). */
const SOURCE_EXT = new Set(["abap", "asddls", "asdcls", "asbdef", "asddlxs", "srvdsrv"]);

/**
 * Sieht der Baum nach abapGit aus? `.abapgit.xml` in der Wurzel genügt;
 * sonst mindestens zwei Dateien eines bekannten Typs mit typischer Endung
 * (`.abap` & Co.) — so wird ein beliebiges Repo mit einer einzelnen
 * `foo.prog.xml` nicht fälschlich zum ABAP-Repo.
 */
export function looksLikeAbapGit(paths: Iterable<string>): boolean {
  let hits = 0;
  for (const p of paths) {
    if (p === ".abapgit.xml") return true;
    const name = p.slice(p.lastIndexOf("/") + 1);
    const f = parseAbapFileName(name);
    if (f && ABAP_TYPE_LABELS[f.type] && SOURCE_EXT.has(f.ext) && ++hits >= 2) return true;
  }
  return false;
}

/** Ordner (alle Ebenen, ohne Wurzel) und größte Ordnertiefe einer Dateiliste. */
export function folderStats(paths: Iterable<string>): { folders: number; maxDepth: number } {
  const folders = new Set<string>();
  let maxDepth = 0;
  for (const p of paths) {
    const segs = p.split("/").slice(0, -1);
    maxDepth = Math.max(maxDepth, segs.length);
    for (let i = 1; i <= segs.length; i++) folders.add(segs.slice(0, i).join("/"));
  }
  return { folders: folders.size, maxDepth };
}

export type AbapFileRef = { path: string; oid: string; size: number | null };

export type AbapObject = {
  /** Kennung für die Adresse der Objektseite: `<ordner>/<name>.<typ>` (Ordner leer = Wurzel). */
  key: string;
  folder: string;
  rawName: string;
  /** Anzeigename, z. B. `ZCL_DEMO_RECHNER`. */
  name: string;
  type: string;
  typeLabel: string;
  files: AbapFileRef[];
  /** Hauptdatei der Metadaten (`<name>.<typ>.xml`), falls vorhanden. */
  xmlPath: string | null;
};

export type AbapGroup = { type: string; label: string; objects: AbapObject[] };
export type AbapPackage = { folder: string; groups: AbapGroup[]; count: number };

export function objectKey(folder: string, rawName: string, type: string): string {
  return folder ? `${folder}/${rawName}.${type}` : `${rawName}.${type}`;
}

/** Zerlegt die Kennung einer Objektseite; null = ungültig. */
export function parseObjectKey(key: string): { folder: string; rawName: string; type: string } | null {
  const slash = key.lastIndexOf("/");
  const folder = slash < 0 ? "" : key.slice(0, slash);
  const m = /^([^./\\]+)\.([a-z0-9]{4})$/.exec(key.slice(slash + 1));
  if (!m) return null;
  return { folder, rawName: m[1], type: m[2] };
}

/**
 * Gruppiert alle Dateien des Baums: Paket (Ordner) → Objekttyp → Objekt.
 * Dateien ohne abapGit-Muster bleiben draußen (`.abapgit.xml`, README …).
 */
export function groupAbapObjects(files: readonly AbapFileRef[]): AbapPackage[] {
  const objects = new Map<string, AbapObject>();
  for (const f of files) {
    const slash = f.path.lastIndexOf("/");
    const folder = slash < 0 ? "" : f.path.slice(0, slash);
    const parsed = parseAbapFileName(f.path.slice(slash + 1));
    if (!parsed) continue;
    const key = objectKey(folder, parsed.rawName, parsed.type);
    let o = objects.get(key);
    if (!o) {
      o = {
        key,
        folder,
        rawName: parsed.rawName,
        // Das Paket heißt in abapGit immer `package.devc.xml` — als Name den Ordner zeigen.
        name: parsed.type === "devc" ? (folder ? folder.slice(folder.lastIndexOf("/") + 1) : "(Wurzel)").toUpperCase() : displayAbapName(parsed.rawName),
        type: parsed.type,
        typeLabel: abapTypeLabel(parsed.type),
        files: [],
        xmlPath: null,
      };
      objects.set(key, o);
    }
    o.files.push(f);
    if (parsed.part === null && parsed.ext === "xml") o.xmlPath = f.path;
  }
  // Ein Objekt braucht eine Quelltext- oder Metadatendatei seines Typs; einzelne
  // fremde Dateien wie `notes.abcd.txt` fallen so heraus.
  const valid = [...objects.values()].filter((o) => o.xmlPath || o.files.some((f) => /\.(abap|asddls|asdcls|asbdef|asddlxs|srvdsrv)$/.test(f.path)));

  const byFolder = new Map<string, Map<string, AbapObject[]>>();
  for (const o of valid) {
    let types = byFolder.get(o.folder);
    if (!types) byFolder.set(o.folder, (types = new Map()));
    const list = types.get(o.type) ?? [];
    list.push(o);
    types.set(o.type, list);
  }
  return [...byFolder.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([folder, types]) => {
      const groups = [...types.entries()]
        .map(([type, objs]) => ({ type, label: abapTypeLabel(type), objects: objs.sort((a, b) => a.name.localeCompare(b.name)) }))
        .sort((a, b) => typeRank(a.type) - typeRank(b.type) || a.type.localeCompare(b.type));
      return { folder, groups, count: groups.reduce((n, g) => n + g.objects.length, 0) };
    });
}

// ---------------------------------------------------------------------------
// Teile eines Objekts (Objektseite)
// ---------------------------------------------------------------------------

/**
 * Art eines Teils: Quelltext, Metadaten-XML, Übersetzung (`.i18n.<sprache>.po`),
 * CDS-Basisinfo (`.baseinfo`) oder sonstige Datei.
 */
export type AbapPartKind = "source" | "xml" | "i18n" | "baseinfo" | "other";

export type AbapPart = {
  path: string;
  fileName: string;
  part: string | null;
  ext: string;
  kind: AbapPartKind;
  /** Lesbarer Abschnittstitel. */
  title: string;
  /** Sortierschlüssel innerhalb des Objekts. */
  rank: number;
  /** Sprache einer Übersetzung (groß, z. B. `DE`). */
  language?: string;
};

const CLASS_PARTS: Record<string, [string, number]> = {
  locals_def: ["Lokale Definitionen", 1],
  locals_imp: ["Lokale Implementierungen", 2],
  macros: ["Makros", 3],
  testclasses: ["Testklassen", 4],
};

const SOURCE_TITLES: Record<string, string> = {
  asddls: "CDS-Quelltext",
  asdcls: "Zugriffssteuerung",
  asbdef: "Verhaltensdefinition",
  asddlxs: "Metadaten-Erweiterung",
  srvdsrv: "Service-Definition",
};

const TEXT_EXT = new Set(["abap", "asddls", "asdcls", "asbdef", "asddlxs", "srvdsrv", "baseinfo", "json", "txt", "po", "html", "css", "js"]);

/**
 * Ordnet die Dateien eines Objekts als Abschnitte: Quelltext in sinnvoller
 * Reihenfolge (Klasse: Hauptteil, lokale Definitionen/Implementierungen,
 * Makros, Testklassen; Funktionsgruppe: Rahmenprogramm, TOP, UXX,
 * Funktionsbausteine, übrige Includes), dann weitere Textdateien, XML zuletzt.
 * `functionNames` (klein) stammen aus den Metadaten der Funktionsgruppe.
 */
export function orderAbapParts(obj: Pick<AbapObject, "rawName" | "type" | "files">, functionNames: ReadonlySet<string> = new Set()): AbapPart[] {
  const parts: AbapPart[] = [];
  const group = obj.rawName.toLowerCase();
  // Includes der Funktionsgruppe: L<gruppe>TOP, L<gruppe>UXX, SAPL<gruppe>; Namensraum `#ns#x` → `#ns#lx`.
  const nsMatch = /^(#[^#]+#)(.*)$/.exec(group);
  const lPrefix = nsMatch ? `${nsMatch[1]}l${nsMatch[2]}` : `l${group}`;
  const saplName = nsMatch ? `${nsMatch[1]}sapl${nsMatch[2]}` : `sapl${group}`;

  for (const f of obj.files) {
    const fileName = f.path.slice(f.path.lastIndexOf("/") + 1);
    const p = parseAbapFileName(fileName);
    if (!p) continue;
    const base = { path: f.path, fileName, part: p.part, ext: p.ext };
    if (p.ext === "xml") {
      parts.push({ ...base, kind: "xml", title: p.part ? `Metadaten ${displayAbapName(p.part)} (XML)` : "Metadaten (XML)", rank: p.part ? 1001 : 1000 });
      continue;
    }
    if (p.ext === "po") {
      const language = i18nLanguageOfPart(p.part);
      if (language) {
        parts.push({ ...base, kind: "i18n", title: `Übersetzung ${language}`, rank: 700, language });
        continue;
      }
    }
    if (p.ext === "baseinfo" && p.part === null) {
      parts.push({ ...base, kind: "baseinfo", title: "Basisinfo", rank: 600 });
      continue;
    }
    if (!TEXT_EXT.has(p.ext)) {
      parts.push({ ...base, kind: "other", title: p.part ? `${displayAbapName(p.part)} (.${p.ext})` : `Datei .${p.ext}`, rank: 900 });
      continue;
    }
    if (p.ext !== "abap") {
      const title = SOURCE_TITLES[p.ext] ?? (p.part ? `${p.part} (.${p.ext})` : `.${p.ext}`);
      parts.push({ ...base, kind: p.ext in SOURCE_TITLES ? "source" : "other", title, rank: p.ext in SOURCE_TITLES ? 0 : 800 });
      continue;
    }
    if (p.part === null) {
      const title = obj.type === "clas" ? "Hauptteil" : "Quelltext";
      parts.push({ ...base, kind: "source", title, rank: 0 });
      continue;
    }
    if (obj.type === "clas" && CLASS_PARTS[p.part]) {
      const [title, rank] = CLASS_PARTS[p.part];
      parts.push({ ...base, kind: "source", title, rank });
      continue;
    }
    if (obj.type === "fugr") {
      const inc = p.part;
      const upper = displayAbapName(inc);
      if (inc === saplName) parts.push({ ...base, kind: "source", title: `Rahmenprogramm ${upper}`, rank: 0 });
      else if (inc === `${lPrefix}top`) parts.push({ ...base, kind: "source", title: `Globale Daten ${upper}`, rank: 1 });
      else if (inc === `${lPrefix}uxx`) parts.push({ ...base, kind: "source", title: `Funktionsbaustein-Liste ${upper}`, rank: 2 });
      else if (functionNames.has(inc) || !inc.startsWith(lPrefix)) parts.push({ ...base, kind: "source", title: `Funktionsbaustein ${upper}`, rank: 3 });
      else parts.push({ ...base, kind: "source", title: `Include ${upper}`, rank: 4 });
      continue;
    }
    parts.push({ ...base, kind: "source", title: displayAbapName(p.part), rank: 5 });
  }
  return parts.sort((a, b) => a.rank - b.rank || a.fileName.localeCompare(b.fileName));
}
