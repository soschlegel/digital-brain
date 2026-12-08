"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";

import type { SidebarProject } from "@/lib/navigation/service";

import { markPlaceSeen, placeFromNotesOrt, placeFromPath } from "./places";

/**
 * Speichert den Besuch eines Projekts bzw. Topics, sobald die Person dort
 * ist (Grundlage für den Punkt „Neues“). Ein Ort ist besucht auf seinen
 * Seiten (`/projekte/<slug>[/topics/<topic>]…`) und in der Notizen-Ansicht,
 * wenn er dort gewählt ist (`/notizen?ort=…`). Im Browser statt beim Rendern:
 * Next.js lädt verlinkte Seiten im Voraus, ein Rendern ist also noch kein
 * Besuch. Über `/api/besuch` statt einer Server Action (die stünde in
 * derselben Warteschlange wie die Aktionen der Person).
 */
export function VisitTracker({ projects }: { projects: SidebarProject[] }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const ort = pathname === "/notizen" ? search.get("ort") : null;
  const place = ort ? placeFromNotesOrt(ort, projects) : placeFromPath(pathname, projects);
  const projectId = place?.projectId ?? null;
  const topicId = place?.topicId ?? null;
  // Auch beim Wechsel der Reiter innerhalb des Orts: Wer dort unterwegs ist, hat das Neue gesehen.
  useEffect(() => {
    if (!projectId) return;
    // Punkt in Leiste und Schublade sofort weg (die Seitenleiste kennt die Notizen-Adresse nicht).
    markPlaceSeen({ projectId, topicId });
    // Fehler (z. B. inzwischen unsichtbar) bleiben still: Der Punkt bleibt dann eben stehen.
    void fetch("/api/besuch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, topicId }),
      keepalive: true,
    }).catch(() => undefined);
  }, [projectId, topicId, pathname]);
  return null;
}
