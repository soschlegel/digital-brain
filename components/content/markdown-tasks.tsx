/**
 * Anklickbare Checkboxen für die gelesene Notiz — Erweiterung der
 * Markdown-Komponente (components/content/markdown.tsx, Prop `taskBox`).
 *
 * Ein rehype-Plugin (läuft NACH rehype-sanitize, setzt nur Zahlen aus dem
 * Syntaxbaum) markiert jede Aufgabenzeile: das `<li>` bekommt die Sprungmarke
 * `aufgabe-z<Zeile>`, die Checkbox `data-task-line` mit der Quellzeile
 * (1-basiert). Die Darstellung der Checkbox übernimmt dann `taskBox`; ohne
 * Treffer bleibt sie wie bisher deaktiviert.
 */
import type { ReactNode } from "react";
import type { Components } from "react-markdown";

type Hast = { type: string; tagName?: string; position?: { start: { line: number } }; properties?: Record<string, unknown>; children?: Hast[] };

/** Zeile (1-basiert) und Häkchen → eigene Checkbox (z. B. zum Abhaken). */
export type TaskBoxRenderer = (line: number, checked: boolean) => ReactNode;

export function rehypeTaskLines() {
  const visit = (node: Hast) => {
    for (const child of node.children ?? []) {
      if (child.type === "element" && child.tagName === "li" && child.position) {
        const isBox = (c: Hast) => c.type === "element" && c.tagName === "input" && c.properties?.type === "checkbox";
        // Steht in der Liste eine Leerzeile zwischen Einträgen, packt Markdown den
        // Inhalt jedes Eintrags in einen Absatz: Die Checkbox ist dann dessen
        // erstes Kind, nicht mehr ein Kind des <li>.
        const firstElement = child.children?.find((c) => c.type === "element");
        const box = child.children?.find(isBox) ?? (firstElement?.tagName === "p" ? firstElement.children?.find(isBox) : undefined);
        if (box) {
          const line = child.position.start.line;
          child.properties = { ...child.properties, id: `aufgabe-z${line}` };
          box.properties = { ...box.properties, dataTaskLine: line };
        }
      }
      visit(child);
    }
  };
  return (tree: Hast) => visit(tree);
}

export function withTaskBoxes(base: Components, taskBox: TaskBoxRenderer | undefined): Components {
  if (!taskBox) return base;
  return {
    ...base,
    li: ({ node: _n, ...p }) => <li className="my-1 scroll-mt-20 rounded target:bg-accent-50" {...p} />,
    input: ({ node: _n, ...p }) => {
      const line = Number((p as Record<string, unknown>)["data-task-line"]);
      if (Number.isInteger(line) && line > 0) return <>{taskBox(line, Boolean(p.checked))}</>;
      return <input className="mr-1 align-middle" {...p} disabled />;
    },
  };
}
