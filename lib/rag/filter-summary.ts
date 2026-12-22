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
  /** Stichwort-Filter (Anzeigename) oder null. */
  tag?: string | null;
}): string[] {
  const place = input.project ? (input.topic ? `${input.project} › ${input.topic}` : input.project) : null;
  return [place, input.includeArchive ? null : "ohne Archiv", input.types.length ? input.types.join(", ") : null, input.tag ? `Stichwort „${input.tag}“` : null].filter(
    (f): f is string => f !== null,
  );
}
