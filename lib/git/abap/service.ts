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

import { abapTypeLabel, displayAbapName, groupAbapObjects, looksLikeAbapGit, orderAbapParts, parseObjectKey, type AbapPackage, type AbapPart } from "./files";
import { abapDescription, abapMetadata, type AbapMetadata } from "./metadata";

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
type AbapOverviewData = { packages: Array<{ folder: string; description: string | null; groups: Array<{ type: string; label: string; objects: AbapOverviewObject[] }> }>; objectCount: number; truncated: boolean };
export type AbapOverview = ResolvedRef & AbapOverviewData;

/** Objektliste: Paket (Ordner) → Typ → Objekt mit Kurzbeschreibung. Leeres Repo → null. */
export async function getAbapOverview(actor: Actor, repoId: string, ref?: string | null): Promise<AbapOverview | null> {
  const resolved = await resolveRepoRef(actor, repoId, ref);
  if (!resolved) return null;
  const cacheKey = `${repoId}:${resolved.commit}`;
  const cached = listCache.get(cacheKey);
  if (cached) return { ...resolved, ...cached };

  const all = await listRepoAllFiles(actor, repoId, { ref: resolved.commit });
  const packages: AbapPackage[] = groupAbapObjects(all?.files ?? []);
  const objects = packages.flatMap((p) => p.groups.flatMap((gr) => gr.objects));
  const xmlPaths = objects.map((o) => o.xmlPath).filter((p): p is string => Boolean(p)).slice(0, LIST_MAX_DESCRIBED);
  const descriptions = new Map<string, string | null>();
  if (xmlPaths.length) {
    const read = await readRepoFiles(actor, repoId, { ref: resolved.commit, paths: xmlPaths, maxBytes: LIST_XML_MAX_BYTES, skipLarger: true });
    const typeOf = new Map(objects.map((o) => [o.xmlPath, o.type]));
    for (const f of read.files) if (f.text) descriptions.set(f.path, abapDescription(typeOf.get(f.path) ?? "", f.text));
  }
  const data: AbapOverviewData = {
    // Pakete sind Überschriften, keine Einträge der Liste.
    objectCount: objects.filter((o) => o.type !== "devc").length,
    truncated: Boolean(all?.truncated) || xmlPaths.length < objects.filter((o) => o.xmlPath).length,
    packages: packages.map((p) => {
      const devc = p.groups.find((gr) => gr.type === "devc")?.objects[0];
      return {
        folder: p.folder,
        description: devc?.xmlPath ? (descriptions.get(devc.xmlPath) ?? null) : null,
        groups: p.groups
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
      };
    }),
  };
  listCache.set(cacheKey, data);
  return { ...resolved, ...data };
}

export type AbapObjectSection = AbapPart & { file: RepoFileContent | null };

export type AbapObjectView = ResolvedRef & {
  key: string;
  folder: string;
  name: string;
  type: string;
  typeLabel: string;
  metadata: AbapMetadata;
  sections: AbapObjectSection[];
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
  const xml = files.find((f) => f.path.endsWith(`/${parsed.rawName}.${parsed.type}.xml`) || f.path === `${parsed.rawName}.${parsed.type}.xml`);
  const xmlText = xml ? (byPath.get(xml.path)?.text ?? null) : null;
  const metadata = xmlText ? abapMetadata(parsed.type, xmlText) : { description: null, facts: [], tables: [], functions: [] };
  const parts = orderAbapParts({ rawName: parsed.rawName, type: parsed.type, files }, new Set(metadata.functions.map((f) => f.name)));
  // Funktionsbausteine: Kurztext an den Abschnittstitel hängen.
  const fnText = new Map(metadata.functions.map((f) => [f.name, f.text]));
  const sections = parts.map((p) => {
    const text = p.part && parsed.type === "fugr" ? fnText.get(p.part) : undefined;
    return { ...p, title: text ? `${p.title} – ${text}` : p.title, file: byPath.get(p.path) ?? null };
  });
  return {
    ...resolved,
    key: opts.key,
    folder: parsed.folder,
    name: parsed.type === "devc" ? (parsed.folder.slice(parsed.folder.lastIndexOf("/") + 1) || "(Wurzel)").toUpperCase() : displayAbapName(parsed.rawName),
    type: parsed.type,
    typeLabel: abapTypeLabel(parsed.type),
    metadata,
    sections,
  };
}
