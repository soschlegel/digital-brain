/**
 * ABAP-Ansicht eines Repos (abapGit-Format) — Dienste mit Akteur.
 *
 * Rechte wie jede Leseansicht: über die Dienste in lib/git/service.ts
 * (VIEWER am Ort des Repos). Geladen wird nur, was die Ansicht braucht:
 * für die Liste der Dateibaum (Namen) und die Metadaten-XML der Objekte
 * (klein, ein git-Prozess), für die Objektseite nur die Dateien des Objekts.
 * Ergebnisse je Commit sind unveränderlich und werden im Prozess kurz
 * zwischengespeichert (nach der Rechteprüfung).
 */
import type { Actor } from "@/lib/access";
import { NotFoundError } from "@/lib/errors";

import { getRepoTree, listRepoAllFiles, readRepoFiles, resolveRepoRef, type RepoFileContent, type ResolvedRef } from "../service";

import { abapTypeLabel, displayAbapName, folderStats, groupAbapObjects, looksLikeAbapGit, orderAbapParts, parseObjectKey, type AbapPackage, type AbapPart } from "./files";
import { parseBaseinfo, parsePo, type BaseinfoResult, type PoResult } from "./i18n";
import { abapDescription, abapMetadata, type AbapMetadata } from "./metadata";
import {
  buildPackageTree,
  derivePackageName,
  packageNameFromDevc,
  parseDotAbapgit,
  ROOT_PACKAGE_LABEL,
  type AbapPackageNode,
  type AbapRepoSettings,
  type PackageNameKind,
} from "./packages";

/** XML der Objektliste: nur kleine Dateien, höchstens so viele Objekte mit Beschreibung. */
const LIST_XML_MAX_BYTES = 64 * 1024;
const LIST_MAX_DESCRIBED = 5000;
/** Objektseite: je Datei höchstens 1 MB Text. */
const OBJECT_FILE_MAX_BYTES = 1024 * 1024;

class Lru<V> {
  private map = new Map<string, V>();
  constructor(private readonly size: number) {}
  get(k: string): V | undefined {
    const v = this.map.get(k);
    if (v !== undefined) {
      this.map.delete(k);
      this.map.set(k, v);
    }
    return v;
  }
  set(k: string, v: V) {
    this.map.delete(k);
    this.map.set(k, v);
    if (this.map.size > this.size) this.map.delete(this.map.keys().next().value as string);
  }
}

const g = globalThis as unknown as { __dbAbapDetect?: Lru<boolean>; __dbAbapList?: Lru<AbapOverviewData> };
const detectCache = (g.__dbAbapDetect ??= new Lru<boolean>(500));
const listCache = (g.__dbAbapList ??= new Lru<AbapOverviewData>(20));

/** Ist der Stand ein abapGit-Repo? (für den Reiter „ABAP-Objekte“). Leeres Repo → false. */
export async function isAbapRepo(actor: Actor, repoId: string, ref?: string | null): Promise<boolean> {
  const resolved = await resolveRepoRef(actor, repoId, ref);
  if (!resolved) return false;
  const key = `${repoId}:${resolved.commit}`;
  const hit = detectCache.get(key);
  if (hit !== undefined) return hit;
  const all = await listRepoAllFiles(actor, repoId, { ref: resolved.commit });
  const result = Boolean(all && looksLikeAbapGit(all.files.map((f) => f.path)));
  detectCache.set(key, result);
  return result;
}

export type AbapOverviewObject = { key: string; name: string; type: string; typeLabel: string; description: string | null; fileCount: number };

/** Ein Knoten des Paketbaums mit seinen Objekten (gruppiert nach Typ). */
export type AbapOverviewPackage = Omit<AbapPackageNode, "children"> & {
  /** Ordner der direkten Unterpakete. */
  children: string[];
  groups: Array<{ type: string; label: string; objects: AbapOverviewObject[] }>;
};

type AbapOverviewData = {
  /** Einstellungen aus `.abapgit.xml`; null = keine (oder unlesbare) Datei. */
  settings: AbapRepoSettings | null;
  hasDotAbapgit: boolean;
  /** Paketbaum in Baumreihenfolge (Tiefensuche). */
  packages: AbapOverviewPackage[];
  objectCount: number;
  truncated: boolean;
};
export type AbapOverview = ResolvedRef & AbapOverviewData;

const DOT_ABAPGIT = ".abapgit.xml";

function devcPath(folder: string): string {
  return folder ? `${folder}/package.devc.xml` : "package.devc.xml";
}

/**
 * Paketbaum mit Objekten: Paket (Ordner, Name nach der Ordnerlogik) → Typ →
 * Objekt mit Kurzbeschreibung. Kosten: ein `ls-tree -r` (nur Namen) und ein
 * `cat-file --batch` für `.abapgit.xml` und die Metadaten-XML (je ≤ 64 KB,
 * höchstens 5000 Objekte mit Beschreibung); je Commit zwischengespeichert.
 * Leeres Repo → null.
 */
export async function getAbapOverview(actor: Actor, repoId: string, ref?: string | null): Promise<AbapOverview | null> {
  const resolved = await resolveRepoRef(actor, repoId, ref);
  if (!resolved) return null;
  const cacheKey = `${repoId}:${resolved.commit}`;
  const cached = listCache.get(cacheKey);
  if (cached) return { ...resolved, ...cached };

  const all = await listRepoAllFiles(actor, repoId, { ref: resolved.commit });
  const files = all?.files ?? [];
  const hasDotAbapgit = files.some((f) => f.path === DOT_ABAPGIT);
  const grouped: AbapPackage[] = groupAbapObjects(files);
  const objects = grouped.flatMap((p) => p.groups.flatMap((gr) => gr.objects));
  const xmlPaths = objects.map((o) => o.xmlPath).filter((p): p is string => Boolean(p)).slice(0, LIST_MAX_DESCRIBED);
  const texts = new Map<string, string>();
  const wanted = hasDotAbapgit ? [DOT_ABAPGIT, ...xmlPaths] : xmlPaths;
  if (wanted.length) {
    const read = await readRepoFiles(actor, repoId, { ref: resolved.commit, paths: wanted, maxBytes: LIST_XML_MAX_BYTES, skipLarger: true });
    for (const f of read.files) if (f.text) texts.set(f.path, f.text);
  }
  const descriptions = new Map<string, string | null>();
  for (const o of objects) if (o.xmlPath && texts.has(o.xmlPath)) descriptions.set(o.xmlPath, abapDescription(o.type, texts.get(o.xmlPath)!));

  const settings = hasDotAbapgit && texts.has(DOT_ABAPGIT) ? parseDotAbapgit(texts.get(DOT_ABAPGIT)!) : null;
  const rootDevc = settings ? texts.get(devcPath(settings.startingFolder)) : undefined;
  const rootName = rootDevc ? packageNameFromDevc(rootDevc) : null;

  const byFolder = new Map(grouped.map((p) => [p.folder, p]));
  const devcDescription = (p: AbapPackage | undefined) => {
    const devc = p?.groups.find((gr) => gr.type === "devc")?.objects[0];
    return devc?.xmlPath ? (descriptions.get(devc.xmlPath) ?? null) : null;
  };
  const tree = buildPackageTree(
    grouped.map((p) => ({
      folder: p.folder,
      objects: p.groups.filter((gr) => gr.type !== "devc").reduce((n, gr) => n + gr.objects.length, 0),
      description: devcDescription(p),
    })),
    settings,
    rootName,
  );

  const data: AbapOverviewData = {
    settings,
    hasDotAbapgit,
    // Pakete sind Knoten des Baums, keine Einträge der Liste.
    objectCount: objects.filter((o) => o.type !== "devc").length,
    truncated: Boolean(all?.truncated) || xmlPaths.length < objects.filter((o) => o.xmlPath).length,
    packages: tree.map((node) => ({
      ...node,
      groups: (byFolder.get(node.folder)?.groups ?? [])
        .filter((gr) => gr.type !== "devc")
        .map((gr) => ({
          type: gr.type,
          label: gr.label,
          objects: gr.objects.map((o) => ({
            key: o.key,
            name: o.name,
            type: o.type,
            typeLabel: o.typeLabel,
            description: o.xmlPath ? (descriptions.get(o.xmlPath) ?? null) : null,
            fileCount: o.files.length,
          })),
        })),
    })),
  };
  listCache.set(cacheKey, data);
  return { ...resolved, ...data };
}

export type RepoContentSummary = ResolvedRef & {
  files: number;
  folders: number;
  /** Tiefste Ordnerebene (0 = alles in der Wurzel). */
  maxDepth: number;
  /** Nur bei abapGit-Repos: Pakete (Knoten des Baums) und Objekte. */
  abap: { packages: number; objects: number } | null;
};

/**
 * Was steckt in einem Stand? (Zusammenfassung nach dem ZIP-Import:
 * „N Dateien in M Ordnern“, bei abapGit zusätzlich Pakete und Objekte.)
 * Leeres Repo → null.
 */
export async function getRepoContentSummary(actor: Actor, repoId: string, ref?: string | null): Promise<RepoContentSummary | null> {
  const resolved = await resolveRepoRef(actor, repoId, ref);
  if (!resolved) return null;
  const all = await listRepoAllFiles(actor, repoId, { ref: resolved.commit });
  const paths = (all?.files ?? []).map((f) => f.path);
  const stats = folderStats(paths);
  let abap: RepoContentSummary["abap"] = null;
  if (await isAbapRepo(actor, repoId, resolved.commit)) {
    const overview = await getAbapOverview(actor, repoId, resolved.commit);
    if (overview) abap = { packages: overview.packages.length, objects: overview.objectCount };
  }
  return { ...resolved, files: paths.length, ...stats, abap };
}

/**
 * Objekt per Typ und Name (wie angezeigt, z. B. `ZCL_DEMO` oder `/DMO/CL_X`)
 * suchen → Kennung `<ordner>/<name>.<typ>`. Mehrere Treffer (gleicher Name
 * in zwei Ordnern): der erste in Baumreihenfolge. Nichts → NotFoundError.
 */
export async function findAbapObjectKey(actor: Actor, repoId: string, opts: { ref?: string | null; type: string; name: string }): Promise<string> {
  const overview = await getAbapOverview(actor, repoId, opts.ref);
  const type = opts.type.trim().toLowerCase();
  const name = opts.name.trim().toUpperCase();
  for (const p of overview?.packages ?? []) {
    for (const gr of p.groups) if (gr.type === type) for (const o of gr.objects) if (o.name === name) return o.key;
  }
  throw new NotFoundError("Objekt nicht gefunden.");
}

/** Glied der Paket-Brotkrume. */
export type AbapPackageCrumb = { folder: string; name: string; nameKind: PackageNameKind };

/**
 * Paketpfad eines Ordners (für Brotkrume und MCP): mit `.abapgit.xml` vom
 * Startordner bis zum Ordner nach der Ordnerlogik, sonst die Ordner selbst.
 */
export function packageCrumbs(settings: AbapRepoSettings | null, folder: string, rootName: string | null = null): AbapPackageCrumb[] {
  const segs = folder ? folder.split("/") : [];
  const crumb = (f: string): AbapPackageCrumb => {
    const n = derivePackageName(settings, f, rootName);
    return { folder: f, name: n.name, nameKind: n.kind };
  };
  if (!settings) return segs.length ? segs.map((_, i) => crumb(segs.slice(0, i + 1).join("/"))) : [crumb("")];
  const start = settings.startingFolder;
  const inside = start === "" || folder === start || folder.startsWith(`${start}/`);
  // Außerhalb des Startordners gibt es keine Pakete — nur den Ordner selbst.
  if (!inside) return [crumb(folder)];
  const from = start ? start.split("/").length : 0;
  const out: AbapPackageCrumb[] = [];
  for (let i = from; i <= segs.length; i++) out.push(crumb(segs.slice(0, i).join("/")));
  return out;
}

export type AbapObjectSection = AbapPart & {
  file: RepoFileContent | null;
  /** Bei Übersetzungen: gelesene PO-Datei (Fehler → Rohansicht). */
  translation?: PoResult;
  /** Bei CDS-Basisinfo: gelesenes JSON. */
  baseinfo?: BaseinfoResult;
};

export type AbapObjectView = ResolvedRef & {
  key: string;
  folder: string;
  name: string;
  type: string;
  typeLabel: string;
  metadata: AbapMetadata;
  sections: AbapObjectSection[];
  settings: AbapRepoSettings | null;
  /** Paketpfad bis zum Paket des Objekts (oberstes zuerst). */
  packagePath: AbapPackageCrumb[];
};

/** Ein Objekt mit allen Teilen in lesbarer Reihenfolge. Unbekannt → NotFoundError. */
export async function getAbapObject(actor: Actor, repoId: string, opts: { ref?: string | null; key: string }): Promise<AbapObjectView> {
  const parsed = parseObjectKey(opts.key);
  if (!parsed) throw new NotFoundError("Objekt nicht gefunden.");
  const resolved = await resolveRepoRef(actor, repoId, opts.ref);
  if (!resolved) throw new NotFoundError("Repo ist leer.");
  // Nur den Ordner des Objekts lesen (Namen), dann nur seine Dateien laden.
  const entries = (await getRepoTree(actor, repoId, { ref: resolved.commit, path: parsed.folder }))?.entries ?? [];
  const prefix = `${parsed.rawName}.${parsed.type}.`;
  const files = entries.filter((e) => e.type === "blob" && e.name.startsWith(prefix)).map((e) => ({ path: e.path, oid: e.oid, size: e.size }));
  if (files.length === 0) throw new NotFoundError("Objekt nicht gefunden.");

  const read = await readRepoFiles(actor, repoId, { ref: resolved.commit, paths: files.map((f) => f.path), maxBytes: OBJECT_FILE_MAX_BYTES });
  const byPath = new Map(read.files.map((f) => [f.path, f]));
  // Für den Paketpfad: Einstellungen und (falls benannt) das Wurzelpaket — zwei kleine Dateien.
  const settingsFile = (await readRepoFiles(actor, repoId, { ref: resolved.commit, paths: [DOT_ABAPGIT], maxBytes: LIST_XML_MAX_BYTES, skipLarger: true })).files[0];
  const settings = settingsFile?.text ? parseDotAbapgit(settingsFile.text) : null;
  let rootName: string | null = null;
  if (settings) {
    const devc = (await readRepoFiles(actor, repoId, { ref: resolved.commit, paths: [devcPath(settings.startingFolder)], maxBytes: LIST_XML_MAX_BYTES, skipLarger: true })).files[0];
    rootName = devc?.text ? packageNameFromDevc(devc.text) : null;
  }
  const xml = files.find((f) => f.path.endsWith(`/${parsed.rawName}.${parsed.type}.xml`) || f.path === `${parsed.rawName}.${parsed.type}.xml`);
  const xmlText = xml ? (byPath.get(xml.path)?.text ?? null) : null;
  const metadata = xmlText ? abapMetadata(parsed.type, xmlText) : { description: null, facts: [], tables: [], functions: [] };
  const parts = orderAbapParts({ rawName: parsed.rawName, type: parsed.type, files }, new Set(metadata.functions.map((f) => f.name)));
  // Funktionsbausteine: Kurztext an den Abschnittstitel hängen.
  const fnText = new Map(metadata.functions.map((f) => [f.name, f.text]));
  const sections = parts.map((p): AbapObjectSection => {
    const text = p.part && parsed.type === "fugr" ? fnText.get(p.part) : undefined;
    const file = byPath.get(p.path) ?? null;
    const section: AbapObjectSection = { ...p, title: text ? `${p.title} – ${text}` : p.title, file };
    if (p.kind === "i18n" && file) section.translation = file.text === null || file.truncated ? { ok: false, error: "Datei ist binär oder zu groß." } : parsePo(file.text);
    if (p.kind === "baseinfo" && file) section.baseinfo = file.text === null || file.truncated ? { ok: false, error: "Datei ist binär oder zu groß." } : parseBaseinfo(file.text);
    return section;
  });
  const packagePath = packageCrumbs(settings, parsed.folder, rootName);
  const own = packagePath.at(-1);
  return {
    ...resolved,
    key: opts.key,
    folder: parsed.folder,
    // Ein Paket heißt im Repo immer `package.devc.xml` — Name aus der Ordnerlogik.
    name: parsed.type === "devc" ? (own?.name ?? ROOT_PACKAGE_LABEL) : displayAbapName(parsed.rawName),
    type: parsed.type,
    typeLabel: abapTypeLabel(parsed.type),
    metadata,
    sections,
    settings,
    packagePath,
  };
}
