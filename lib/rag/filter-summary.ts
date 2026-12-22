/**
 * Gesetzte Filter der Suche als kurze Texte („Haushalt › Versicherungen“,
 * „ohne Archiv“, „Notizen, Links“). Am Handy stehen sie neben dem
 * eingeklappten Knopf „Filter“ (components/search/search-filters.tsx).
 * Standardwerte (alle Orte, Archiv eingeschlossen, alle Quellarten) zählen
 * nicht als Filter.
 */
export function activeSearchFilters(input: {
  project: string | null;
  topic: string | null;
  includeArchive: boolean;
  types: string[];
}): string[] {
  const place = input.project ? (input.topic ? `${input.project} › ${input.topic}` : input.project) : null;
  return [place, input.includeArchive ? null : "ohne Archiv", input.types.length ? input.types.join(", ") : null].filter((f): f is string => f !== null);
}
