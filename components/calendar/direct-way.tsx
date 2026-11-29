/**
 * Weg 2 (direkt eintragen) für den Bestätigungsdialog. Ohne die echte
 * Google-Anbindung gibt es ihn nicht — der Dialog zeigt dann nur Weg 1.
 */
import type { Actor } from "@/lib/access";

import type { DirectWay } from "./calendar-dialog";

export type DirectWayFactory = (noteId: string, key: string) => DirectWay;

export async function directWayFor(_actor: Actor, _place: { projectId: string; topicId: string | null }): Promise<DirectWayFactory> {
  return () => null;
}
