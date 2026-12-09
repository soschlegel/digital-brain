/**
 * Text einer Grafik für die Suche (RAG). Rein: keine Datenbank, keine
 * Rechte — die Quellen-Registry des RAG-Pakets ruft das mit dem geladenen
 * Datensatz auf.
 */
import type { DiagramKind } from "@/lib/generated/prisma/client";

export type IndexableDiagram = { title: string; kind: DiagramKind; content: string };

/** Texte der (nicht gelöschten) Textelemente einer Excalidraw-Szene, in Zeichenreihenfolge. */
export function excalidrawTexts(content: string): string[] {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return [];
  }
  if (!data || typeof data !== "object" || !Array.isArray((data as { elements?: unknown }).elements)) return [];
  const out: string[] = [];
  for (const el of (data as { elements: unknown[] }).elements) {
    if (!el || typeof el !== "object") continue;
    const e = el as { type?: unknown; isDeleted?: unknown; text?: unknown; originalText?: unknown; name?: unknown };
    if (e.isDeleted === true) continue;
    // Rahmen (frame) tragen ihren Namen als Beschriftung.
    const raw = e.type === "text" ? (typeof e.originalText === "string" ? e.originalText : e.text) : e.type === "frame" ? e.name : undefined;
    if (typeof raw === "string" && raw.trim()) out.push(raw.trim());
  }
  return out;
}

/**
 * Titel und Suchtext einer Grafik.
 * - Mermaid: Titel + Quelltext.
 * - Excalidraw: Titel + Texte der Textelemente (je Zeile eins).
 * `text` beginnt mit dem Titel, damit auch Grafiken ohne Inhalt über ihren
 * Namen gefunden werden. `null`, wenn es nichts zu indexieren gibt (leerer
 * Titel und kein Text).
 */
export function diagramIndexText(diagram: IndexableDiagram): { title: string; text: string } | null {
  const title = diagram.title.trim();
  const body = diagram.kind === "MERMAID" ? diagram.content.replace(/\r\n?/g, "\n").trim() : excalidrawTexts(diagram.content).join("\n");
  const text = [title, body].filter(Boolean).join("\n\n");
  if (!text) return null;
  return { title, text };
}
