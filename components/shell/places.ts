"use client";

import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import type { SidebarProject } from "@/lib/navigation/service";

export type Place = { projectId: string; topicId: string | null };

/** Ort zur Adresse: `/projekte/<slug>[/…]` bzw. `/projekte/<slug>/topics/<topic>[/…]`. */
export function placeFromPath(pathname: string, projects: SidebarProject[]): Place | null {
  const m = /^\/projekte\/([^/]+)(?:\/topics\/([^/]+))?/.exec(pathname);
  if (!m) return null;
  return placeOf(safeDecode(m[1]), m[2] ? safeDecode(m[2]) : null, projects);
}

/** Ort aus dem Parameter `ort` der Notizen-Ansicht (`<projekt>` bzw. `<projekt>/<topic>`). */
export function placeFromNotesOrt(ort: string, projects: SidebarProject[]): Place | null {
  const [p, t, ...rest] = ort.split("/");
  if (!p || rest.length > 0) return null;
  return placeOf(p, t ?? null, projects);
}

function placeOf(slug: string, topicSlug: string | null, projects: SidebarProject[]): Place | null {
  const project = projects.find((p) => p.slug === slug);
  if (!project) return null;
  if (!topicSlug) return { projectId: project.id, topicId: null };
  const topic = project.topics.find((t) => t.slug === topicSlug);
  return topic ? { projectId: project.id, topicId: topic.id } : null;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export const placeKey = (p: Place) => (p.topicId ? `t:${p.topicId}` : `p:${p.projectId}`);

const SEEN_EVENT = "db:ort-gesehen";

/** Meldet einen geöffneten Ort an Leiste und Schublade (z. B. aus der Notizen-Ansicht). */
export function markPlaceSeen(place: Place) {
  window.dispatchEvent(new CustomEvent<string>(SEEN_EVENT, { detail: placeKey(place) }));
}

/**
 * Punkt „Neues“ ohne Neuladen aktuell halten: Die Leiste kommt aus dem
 * App-Layout und wird beim Navigieren nicht neu gerendert. Orte, die in
 * dieser Sitzung geöffnet wurden, gelten bis zu neuen Daten vom Server als
 * gesehen (der Besuch selbst wird über `VisitTracker` gespeichert).
 */
export function useSeenPlaces(projects: SidebarProject[]) {
  const pathname = usePathname();
  const current = useMemo(() => placeFromPath(pathname, projects), [pathname, projects]);
  const [seen, setSeen] = useState<{ source: SidebarProject[]; keys: Set<string> }>({ source: projects, keys: new Set() });
  // Neue Daten vom Server: dort ist der Besuch schon berücksichtigt — von vorn.
  let keys = seen.source === projects ? seen.keys : new Set<string>();
  if (current && !keys.has(placeKey(current))) keys = new Set([...keys, placeKey(current)]);
  if (seen.source !== projects || keys !== seen.keys) setSeen({ source: projects, keys });

  useEffect(() => {
    const onSeen = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      setSeen((s) => (s.keys.has(key) ? s : { source: s.source, keys: new Set([...s.keys, key]) }));
    };
    window.addEventListener(SEEN_EVENT, onSeen);
    return () => window.removeEventListener(SEEN_EVENT, onSeen);
  }, []);

  const topicNew = (t: { id: string; hasNew: boolean }) => t.hasNew && !keys.has(`t:${t.id}`);
  const projectNew = (p: SidebarProject) => (p.ownNew && !keys.has(`p:${p.id}`)) || p.topics.some(topicNew);
  return { current, topicNew, projectNew };
}
