/** Speichern aus dem Browser über PUT /api/grafiken/<id> (siehe Route-Handler). */
export type SaveResult = { ok: true; version: number; changed: boolean } | { ok: false; status: number; error: string };

export async function saveDiagram(
  diagramId: string,
  body: { content: string; baseVersion?: number; preview?: string | null; autosave?: boolean },
): Promise<SaveResult> {
  try {
    const res = await fetch(`/api/grafiken/${encodeURIComponent(diagramId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
    });
    const data = (await res.json().catch(() => ({}))) as { version?: number; changed?: boolean; error?: string };
    if (!res.ok || typeof data.version !== "number") {
      return { ok: false, status: res.status, error: data.error ?? `Speichern fehlgeschlagen (${res.status}).` };
    }
    return { ok: true, version: data.version, changed: Boolean(data.changed) };
  } catch {
    return { ok: false, status: 0, error: "Keine Verbindung zum Server." };
  }
}

export type SaveStatus =
  | { state: "saved"; version: number }
  | { state: "dirty" }
  | { state: "saving" }
  | { state: "error"; message: string }
  | { state: "readonly" };

export function saveStatusText(s: SaveStatus): string {
  switch (s.state) {
    case "saved":
      return `Gespeichert (Version ${s.version})`;
    case "dirty":
      return "Ungespeicherte Änderungen";
    case "saving":
      return "Speichert…";
    case "error":
      return `Fehler: ${s.message}`;
    case "readonly":
      return "Nur lesen";
  }
}
