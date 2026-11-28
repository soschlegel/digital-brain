import { notFound } from "next/navigation";

import { NotFoundError } from "@/lib/errors";

/** Dienstaufruf für Seiten: NotFoundError → 404-Seite. */
export async function orNotFound<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
}

/** Gehört der Inhalt zu genau diesem Ort (Projekt + Topic bzw. ohne Topic)? */
export function samePlace(item: { projectId: string; topicId: string | null }, place: { projectId: string; topicId: string | null }): boolean {
  return item.projectId === place.projectId && item.topicId === place.topicId;
}
