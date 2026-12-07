/** Adressen der Repo-Seiten (Projekt- bzw. Topic-Ebene) und der Git-Adresse. */
import { contentBase, type ContentPlace } from "@/lib/content/links";

import { packageAnchor } from "./abap/packages";

export type RepoPlace = ContentPlace;

export function reposHref(place: RepoPlace): string {
  return `${contentBase(place)}/repos`;
}

export function repoHref(place: RepoPlace, slug: string): string {
  return `${reposHref(place)}/${encodeURIComponent(slug)}`;
}

function encPath(p: string): string {
  return p
    .split("/")
    .filter(Boolean)
    .map((s) => encodeURIComponent(s))
    .join("/");
}

function withQuery(base: string, q: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  const s = sp.toString();
  return s ? `${base}?${s}` : base;
}

/** Ordneransicht; `ref` leer = Standard-Branch. */
export function repoTreeHref(place: RepoPlace, slug: string, ref: string | null | undefined, path: string): string {
  const p = encPath(path);
  return withQuery(p ? `${repoHref(place, slug)}/baum/${p}` : repoHref(place, slug), { ref });
}

/** Dateiansicht, optional mit hervorgehobenem Zeilenbereich (Sprungmarke auf die erste Zeile). */
export function repoFileHref(place: RepoPlace, slug: string, ref: string | null | undefined, path: string, lines?: { start: number; end?: number }): string {
  return repoFileHrefFrom(repoHref(place, slug), ref, path, lines);
}

/** Wie repoFileHref, aber ab der Adresse der Repo-Seite (z. B. aus der Such-Registry). */
export function repoFileHrefFrom(repoBase: string, ref: string | null | undefined, path: string, lines?: { start: number; end?: number }): string {
  const base = withQuery(`${repoBase}/datei/${encPath(path)}`, {
    ref,
    zeilen: lines ? (lines.end && lines.end !== lines.start ? `${lines.start}-${lines.end}` : String(lines.start)) : undefined,
  });
  return lines ? `${base}#L${lines.start}` : base;
}

export function repoLogHref(place: RepoPlace, slug: string, ref?: string | null, path?: string | null, page?: number): string {
  return withQuery(`${repoHref(place, slug)}/verlauf`, { ref, pfad: path || undefined, seite: page && page > 1 ? page : undefined });
}

export function repoCommitHref(place: RepoPlace, slug: string, oid: string): string {
  return `${repoHref(place, slug)}/commit/${oid}`;
}

export function repoSettingsHref(place: RepoPlace, slug: string): string {
  return `${repoHref(place, slug)}/einstellungen`;
}

/** Download einer Datei (Route-Handler, Sitzung). */
export function repoRawHref(repoId: string, ref: string, path: string): string {
  return withQuery(`/api/repos/${encodeURIComponent(repoId)}/raw`, { ref, path });
}

/** Pfad der Git-Adresse (ohne Host): `/git/<projekt>/<repo>.git`. */
export function gitUrlPath(projectSlug: string, repoSlug: string): string {
  return `/git/${encodeURIComponent(projectSlug)}/${encodeURIComponent(repoSlug)}.git`;
}

/** Paketbaum der ABAP-Ansicht, aufgeklappt bis zum Paket (Ordner) und dorthin gesprungen. */
export function repoAbapPackageHref(place: RepoPlace, slug: string, ref: string | null | undefined, folder: string): string {
  return `${withQuery(`${repoHref(place, slug)}/abap`, { ref, paket: folder || "/" })}#${packageAnchor(folder)}`;
}

/** ABAP-Ansicht (abapGit): Objektliste bzw. mit `key` (`<ordner>/<name>.<typ>`) die Objektseite. */
export function repoAbapHref(place: RepoPlace, slug: string, ref: string | null | undefined, key?: string): string {
  const k = key ? encPath(key) : "";
  return withQuery(k ? `${repoHref(place, slug)}/abap/${k}` : `${repoHref(place, slug)}/abap`, { ref });
}
