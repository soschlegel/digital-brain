/** Adressen der Inhaltsseiten (Projekt- bzw. Topic-Ebene). */
export type ContentPlace = { projectSlug: string; topicSlug?: string | null };

export function contentBase(place: ContentPlace): string {
  const p = `/projekte/${encodeURIComponent(place.projectSlug)}`;
  return place.topicSlug ? `${p}/topics/${encodeURIComponent(place.topicSlug)}` : p;
}

export function noteHref(place: ContentPlace, noteId?: string): string {
  return `${contentBase(place)}/notizen${noteId ? `/${noteId}` : ""}`;
}

export function fileHref(place: ContentPlace, fileId?: string): string {
  return `${contentBase(place)}/dateien${fileId ? `/${fileId}` : ""}`;
}

/** Gesammelte Links („Links“, Modell Bookmark) — Einträge in der App, nie die Zieladresse. */
export function bookmarkHref(place: ContentPlace, bookmarkId?: string): string {
  return `${contentBase(place)}/links${bookmarkId ? `/${bookmarkId}` : ""}`;
}

/** Grafiken (Mermaid, Excalidraw). */
export function diagramHref(place: ContentPlace, diagramId?: string): string {
  return `${contentBase(place)}/grafiken${diagramId ? `/${diagramId}` : ""}`;
}

/** Ordneransicht der Dateien. */
export function folderHref(place: ContentPlace, folder: string): string {
  return `${fileHref(place)}${folder ? `?ordner=${encodeURIComponent(folder)}` : ""}`;
}
