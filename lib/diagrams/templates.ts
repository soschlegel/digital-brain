/**
 * Vorlagen für neue Mermaid-Grafiken (gängige Diagrammarten). Rein, damit
 * Oberfläche und Dienste (z. B. später MCP) dieselben Vorlagen nutzen.
 */
export type MermaidTemplate = { id: string; label: string; source: string };

export const MERMAID_TEMPLATES: readonly MermaidTemplate[] = [
  {
    id: "flowchart",
    label: "Ablauf",
    source: `flowchart TD
    A[Start] --> B{Bedingung erfüllt?}
    B -- Ja --> C[Weiter]
    B -- Nein --> D[Abbrechen]
    C --> E[Ende]
    D --> E`,
  },
  {
    id: "sequence",
    label: "Sequenz",
    source: `sequenceDiagram
    participant Nutzer
    participant App
    participant Datenbank
    Nutzer->>App: Anfrage
    App->>Datenbank: Abfrage
    Datenbank-->>App: Ergebnis
    App-->>Nutzer: Antwort`,
  },
  {
    id: "er",
    label: "ER-Diagramm",
    source: `erDiagram
    PROJEKT ||--o{ TOPIC : enthaelt
    PROJEKT ||--o{ GRAFIK : enthaelt
    TOPIC ||--o{ GRAFIK : enthaelt
    PROJEKT {
        string name
        string slug
    }
    GRAFIK {
        string titel
        string art
    }`,
  },
  {
    id: "mindmap",
    label: "Mindmap",
    source: `mindmap
  root((Thema))
    Idee A
      Detail 1
      Detail 2
    Idee B
    Idee C`,
  },
  {
    id: "gantt",
    label: "Gantt",
    source: `gantt
    title Projektplan
    dateFormat YYYY-MM-DD
    section Planung
    Anforderungen     :a1, 2026-01-05, 7d
    Entwurf           :a2, after a1, 5d
    section Umsetzung
    Bauen             :b1, after a2, 14d
    Testen            :b2, after b1, 7d`,
  },
  {
    id: "state",
    label: "Zustände",
    source: `stateDiagram-v2
    [*] --> Entwurf
    Entwurf --> Pruefung : einreichen
    Pruefung --> Entwurf : ablehnen
    Pruefung --> Freigegeben : freigeben
    Freigegeben --> [*]`,
  },
];

export const DEFAULT_MERMAID_TEMPLATE = MERMAID_TEMPLATES[0];

export function mermaidTemplate(id: string | undefined | null): MermaidTemplate | undefined {
  return MERMAID_TEMPLATES.find((t) => t.id === id);
}
