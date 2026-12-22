/**
 * Gemeinsame Typen der Listen über mehrere Orte eines Projekts (Projekt
 * direkt und Topics) in EINER Abfrage — genutzt von den MCP-Werkzeugen
 * `list_notes`, `list_diagrams`, `list_files`, `list_links`. Die Rechte
 * prüft jeder Dienst über `readableWhereAtPlaces` (lib/access).
 */

/** Orte eines Projekts (`null` = direkt am Projekt) und der gewünschte Ausschnitt. */
export type ListPlaces = { projectId: string; topicIds: ReadonlyArray<string | null>; skip: number; take: number };

/** Ausschnitt einer Liste: die Zeilen ab `skip` und die Gesamtzahl aller Treffer. */
export type PlacesPage<T> = { items: T[]; total: number };
