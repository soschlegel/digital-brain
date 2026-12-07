"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { recordVisitAction } from "@/app/(app)/navigation-actions";
import type { SidebarProject } from "@/lib/navigation/service";

import { placeFromPath } from "./places";

/**
 * Speichert den Besuch eines Projekts bzw. Topics, sobald die Person dort
 * ist (Grundlage für den Punkt „Neues“). Im Browser statt beim Rendern: Next.js
 * lädt verlinkte Seiten im Voraus, ein Rendern ist also noch kein Besuch.
 */
export function VisitTracker({ projects }: { projects: SidebarProject[] }) {
  const pathname = usePathname();
  const place = placeFromPath(pathname, projects);
  const projectId = place?.projectId ?? null;
  const topicId = place?.topicId ?? null;
  // Auch beim Wechsel der Reiter innerhalb des Orts: Wer dort unterwegs ist, hat das Neue gesehen.
  useEffect(() => {
    if (projectId) void recordVisitAction(projectId, topicId);
  }, [projectId, topicId, pathname]);
  return null;
}
