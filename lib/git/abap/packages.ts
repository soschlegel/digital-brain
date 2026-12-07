/**
 * Pakete eines abapGit-Repos: Einstellungen aus `.abapgit.xml` und der
 * Paketbaum mit Namen, die aus den Ordnern abgeleitet werden (rein).
 *
 * Regeln von abapGit (docs.abapgit.org, „Repository Settings → .abapgit.xml“,
 * Abschnitt „Folder Logic“; Umkehrung `path_to_package` in abapGits
 * `zcl_abapgit_folder_logic`):
 * - Der Startordner (`STARTING_FOLDER`, Vorgabe `/src/`) ist das
 *   Wurzelpaket des Repos. Dessen NAME steht nirgends im Repo — er hängt
 *   davon ab, an welches Paket das Repo im System gebunden wird. Ordner
 *   außerhalb des Startordners liest abapGit nicht als Pakete.
 * - `PREFIX` (Vorgabe ohne Angabe): Unterpaket = `<ELTERNPAKET>_<ORDNER>`
 *   (`ZFOO` → `/src/bar` = `ZFOO_BAR` → `/src/bar/qux` = `ZFOO_BAR_QUX`).
 * - `FULL`: Ordnername = vollständiger Paketname, `#` steht für `/` der
 *   Namensräume (`/src/#dmo#flight` = `/DMO/FLIGHT`). Einzige Lücke: Ist das
 *   Wurzelpaket lokal (`$…`), stellt abapGit `$` voran — das wissen wir nicht.
 * - `MIXED`: Unterpaket = `<WURZELPAKET>_<ORDNER>` auf jeder Ebene
 *   (`ZBASE` → `/src/zfoo/zbar` = `ZBASE_ZBAR`).
 *
 * Folge: Bei FULL sind alle Unterpakete sicher benannt, bei PREFIX und MIXED
 * nur bis auf den unbekannten Namen des Wurzelpakets — sie erscheinen als
 * `…_BAR_QUX` (Art `relative`). Nichts wird geraten: Ohne `.abapgit.xml`,
 * bei unbekannter Ordnerlogik und außerhalb des Startordners bleibt es beim
 * Ordnernamen (Art `folder`).
 */
import { childText, child, findFirst, parseXml, type XmlElement } from "./xml";

export type FolderLogic = "PREFIX" | "FULL" | "MIXED";

export type AbapRepoSettings = {
  /** Startordner als Repo-Pfad ohne Schrägstriche, "" = Wurzel. */
  startingFolder: string;
  /** Wie angegeben (groß); ohne Angabe die Vorgabe PREFIX. */
  folderLogic: string;
  /** Hauptsprache (`sy-langu`, z. B. `E`, `D`) oder null. */
  masterLanguage: string | null;
  /** Übersetzungssprachen (ISO, zwei Buchstaben) laut `I18N_LANGUAGES`. */
  i18nLanguages: string[];
};

/** Unterstützte Ordnerlogik oder null (unbekannter Wert). */
export function knownFolderLogic(value: string): FolderLogic | null {
  return value === "PREFIX" || value === "FULL" || value === "MIXED" ? value : null;
}

/** Startordner normalisieren: `/src/` → `src`; Ungültiges (`..`, Backslash) → null. */
export function normalizeStartingFolder(raw: string): string | null {
  const s = raw.trim().replace(/^\/+|\/+$/g, "");
  if (!s) return "";
  const parts = s.split("/");
  if (parts.some((p) => !p || p === "." || p === ".." || /[\\\x00-\x1f]/.test(p))) return null;
  return parts.join("/");
}

/**
 * Liest `.abapgit.xml` (Wurzel `asx:abap` → `asx:values` → `DATA`; ältere
 * Dateien hüllen das zusätzlich in `<abapGit>`). Kaputtes XML → null.
 */
export function parseDotAbapgit(xml: string): AbapRepoSettings | null {
  let doc: XmlElement;
  try {
    doc = parseXml(xml, { maxBytes: 256 * 1024 });
  } catch {
    return null;
  }
  const data = child(findFirst(doc, ["asx:values"]), "DATA");
  if (!data) return null;
  const start = normalizeStartingFolder(childText(data, "STARTING_FOLDER") || "/src/");
  const langs = child(data, "I18N_LANGUAGES");
  const i18n = langs
    ? [...new Set(langs.children.map((c) => c.text.trim().toUpperCase()).filter((l) => /^[A-Z]{2}$/.test(l)))]
    : [];
  // Manche Fassungen schreiben die Sprachen auch als Komma-Liste in ein Element.
  if (langs && i18n.length === 0) for (const l of langs.text.split(",")) if (/^[A-Za-z]{2}$/.test(l.trim())) i18n.push(l.trim().toUpperCase());
  return {
    startingFolder: start ?? "src",
    folderLogic: (childText(data, "FOLDER_LOGIC") || "PREFIX").toUpperCase(),
    masterLanguage: childText(data, "MASTER_LANGUAGE").toUpperCase() || null,
    i18nLanguages: i18n,
  };
}

/**
 * Name des Wurzelpakets aus dessen `package.devc.xml` — nur, wenn die Datei
 * ihn ausdrücklich nennt (`DEVC/DEVCLASS`; abapGit schreibt ihn
 * üblicherweise NICHT hinein). Sonst null.
 */
export function packageNameFromDevc(xml: string): string | null {
  let doc: XmlElement;
  try {
    doc = parseXml(xml, { maxBytes: 256 * 1024 });
  } catch {
    return null;
  }
  const name = childText(child(findFirst(doc, ["asx:values"]), "DEVC"), "DEVCLASS").toUpperCase();
  return /^[A-Z0-9_$/]{1,30}$/.test(name) ? name : null;
}

/** Lesbare Bezeichnung der Ordnerlogik. */
export function folderLogicLabel(value: string): string {
  switch (value) {
    case "PREFIX":
      return "PREFIX (Unterpaket = Elternpaket_Ordner)";
    case "FULL":
      return "FULL (Ordner = Paketname)";
    case "MIXED":
      return "MIXED (Unterpaket = Wurzelpaket_Ordner)";
    default:
      return `${value} (unbekannt — Ordner werden angezeigt)`;
  }
}

/**
 * Art des angezeigten Namens:
 * - `exact`: sicher abgeleiteter Paketname,
 * - `relative`: Paketname bis auf den unbekannten Namen des Wurzelpakets (`…_SUB`),
 * - `root`: das Wurzelpaket (Startordner), Name unbekannt,
 * - `folder`: kein Paketname ableitbar, gezeigt wird der Ordner.
 */
export type PackageNameKind = "exact" | "relative" | "root" | "folder";

export type PackageName = { name: string; kind: PackageNameKind };

/** Ordnersegment → Teil eines Paketnamens (groß, `#` → `/`, `%xx` dekodiert). */
function segmentName(seg: string): string {
  return seg.replace(/#/g, "/").replace(/%([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))).toUpperCase();
}

const UNKNOWN_ROOT = "…";
export const ROOT_PACKAGE_LABEL = "(Wurzelpaket)";

/**
 * Paketname für einen Ordner (Repo-Pfad) nach den Regeln oben.
 * `rootName`: verlässlich bekannter Name des Wurzelpakets (sonst null).
 */
export function derivePackageName(settings: AbapRepoSettings | null, folder: string, rootName: string | null = null): PackageName {
  const lastSeg = folder ? folder.slice(folder.lastIndexOf("/") + 1) : "";
  const asFolder: PackageName = { name: folder || "/", kind: "folder" };
  if (!settings) return { name: lastSeg || "/", kind: "folder" };
  const start = settings.startingFolder;
  const inside = start === "" || folder === start || folder.startsWith(`${start}/`);
  if (!inside) return asFolder;
  if (folder === start) return rootName ? { name: rootName, kind: "exact" } : { name: ROOT_PACKAGE_LABEL, kind: "root" };
  const rel = (start ? folder.slice(start.length + 1) : folder).split("/");
  const logic = knownFolderLogic(settings.folderLogic);
  if (!logic) return { name: lastSeg, kind: "folder" };
  const root = rootName ?? UNKNOWN_ROOT;
  const kind: PackageNameKind = rootName ? "exact" : "relative";
  switch (logic) {
    case "FULL": {
      const name = segmentName(rel[rel.length - 1]);
      // Lokales Wurzelpaket ($…): abapGit stellt `$` voran.
      return { name: rootName?.startsWith("$") && !name.startsWith("$") ? `$${name}` : name, kind: "exact" };
    }
    case "PREFIX":
      return { name: [root, ...rel.map(segmentName)].join("_"), kind };
    case "MIXED":
      return { name: `${root}_${segmentName(rel[rel.length - 1])}`, kind };
  }
}

// ---------------------------------------------------------------------------
// Baum
// ---------------------------------------------------------------------------

export type PackageFolderInput = {
  folder: string;
  /** Objekte direkt in diesem Ordner (ohne das Paket selbst). */
  objects: number;
  description?: string | null;
};

export type AbapPackageNode = {
  folder: string;
  name: string;
  nameKind: PackageNameKind;
  description: string | null;
  /** Ordner des Elternknotens; null = oberste Ebene. */
  parent: string | null;
  depth: number;
  children: string[];
  /** Objekte direkt im Paket. */
  direct: number;
  /** Objekte inklusive aller Unterpakete. */
  total: number;
};

function parentFolder(f: string): string | null {
  if (!f) return null;
  const i = f.lastIndexOf("/");
  return i < 0 ? "" : f.slice(0, i);
}

function isUnder(folder: string, base: string): boolean {
  return base === "" || folder === base || folder.startsWith(`${base}/`);
}

/** Längster gemeinsamer Elternordner aller Ordner ("" = Wurzel). */
export function commonFolder(folders: readonly string[]): string {
  if (folders.length === 0) return "";
  let parts = folders[0] ? folders[0].split("/") : [];
  for (const f of folders.slice(1)) {
    const p = f ? f.split("/") : [];
    let i = 0;
    while (i < parts.length && i < p.length && parts[i] === p[i]) i++;
    parts = parts.slice(0, i);
  }
  return parts.join("/");
}

/**
 * Paketbaum aus den Ordnern mit Objekten: Zwischenordner bis zum
 * Startordner (bzw. ohne `.abapgit.xml` bis zum gemeinsamen Elternordner)
 * werden Knoten, auch wenn sie selbst keine Objekte haben. Ordner außerhalb
 * des Startordners hängen nur unter Ordnern, die selbst Knoten sind.
 * Ergebnis in Baumreihenfolge (Tiefensuche, Geschwister nach Name).
 * Aufwand linear in der Zahl der Ordner mal Tiefe.
 */
export function buildPackageTree(input: readonly PackageFolderInput[], settings: AbapRepoSettings | null, rootName: string | null = null): AbapPackageNode[] {
  const withContent = input.filter((i) => i.objects > 0 || i.description != null);
  const base = settings ? settings.startingFolder : commonFolder(withContent.map((i) => i.folder));
  const info = new Map(input.map((i) => [i.folder, i]));
  const nodes = new Set<string>();
  for (const i of input) {
    nodes.add(i.folder);
    if (!isUnder(i.folder, base)) continue;
    // Zwischenordner bis zum Startordner ergänzen.
    for (let p = parentFolder(i.folder); p !== null && isUnder(p, base); p = parentFolder(p)) {
      nodes.add(p);
      if (p === base) break;
    }
  }
  const parentOf = (f: string): string | null => {
    // Der Startordner ist immer oberste Ebene; aus ihm führt kein Weg hinaus.
    if (f === base) return null;
    const inside = isUnder(f, base);
    for (let p = parentFolder(f); p !== null; p = parentFolder(p)) {
      if (inside && !isUnder(p, base)) return null;
      if (nodes.has(p)) return p;
    }
    return null;
  };
  const byFolder = new Map<string, AbapPackageNode>();
  for (const f of nodes) {
    const name = derivePackageName(settings, f, rootName);
    const i = info.get(f);
    byFolder.set(f, {
      folder: f,
      name: name.name,
      nameKind: name.kind,
      description: i?.description ?? null,
      parent: parentOf(f),
      depth: 0,
      children: [],
      direct: i?.objects ?? 0,
      total: 0,
    });
  }
  for (const n of byFolder.values()) if (n.parent !== null) byFolder.get(n.parent)?.children.push(n.folder);
  const sortKey = (f: string) => byFolder.get(f)!.folder;
  const out: AbapPackageNode[] = [];
  const visit = (f: string, depth: number): number => {
    const n = byFolder.get(f)!;
    n.depth = depth;
    out.push(n);
    n.children.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    let total = n.direct;
    for (const c of n.children) total += visit(c, depth + 1);
    n.total = total;
    return total;
  };
  // Startordner zuerst, danach übrige oberste Knoten nach Pfad.
  const roots = [...byFolder.values()].filter((n) => n.parent === null).map((n) => n.folder);
  roots.sort((a, b) => (a === base ? -1 : b === base ? 1 : a.localeCompare(b)));
  for (const r of roots) visit(r, 0);
  // Leere Äste (nur Zwischenordner ohne Objekte darunter) weglassen.
  return out.filter((n) => n.total > 0 || n.description != null);
}

/** Kette der Knoten von oben bis zum Ordner (für die Brotkrume). */
export function packagePath(nodes: readonly AbapPackageNode[], folder: string): AbapPackageNode[] {
  const byFolder = new Map(nodes.map((n) => [n.folder, n]));
  const chain: AbapPackageNode[] = [];
  for (let n = byFolder.get(folder); n; n = n.parent === null ? undefined : byFolder.get(n.parent)) chain.unshift(n);
  return chain;
}

/** Sprungmarke eines Paketknotens (eindeutig je Ordner, nur sichere Zeichen). */
export function packageAnchor(folder: string): string {
  return `paket-${encodeURIComponent(folder || "/").replace(/[%_.!~*'()]/g, (c) => (c === "%" ? "_" : `_${c.charCodeAt(0).toString(16).toUpperCase()}`))}`;
}
