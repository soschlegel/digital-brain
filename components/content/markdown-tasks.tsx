/**
 * Anklickbare Checkboxen für die gelesene Notiz — Erweiterung der
 * Markdown-Komponente (components/content/markdown.tsx, Prop `taskBox`).
 *
 * Ein rehype-Plugin (läuft NACH rehype-sanitize, setzt nur Zahlen aus dem
 * Syntaxbaum) markiert jede Aufgabenzeile: das `<li>` bekommt die Sprungmarke
 * `aufgabe-z<Zeile>`, die Checkbox `data-task-line` mit der Quellzeile
 * (1-basiert). Die Darstellung der Checkbox übernimmt dann `taskBox`; ohne
 * Treffer bleibt sie wie bisher deaktiviert. Ein zweites Plugin
 * (rehypeTaskArchive) stellt abgehakte Einträge in ein eingeklapptes Archiv
 * unter ihrer Liste.
 */
import { createElement, type ElementType, type ReactNode } from "react";
import type { Components } from "react-markdown";

import { TaskArchive } from "@/components/tasks/task-archive";

/**
 * Hängender Einzug einer Aufgabenzeile: Der Eintrag rückt um die Spalte des
 * Kästchens ein, das Kästchen um dasselbe Maß zurück — so stehen
 * Folgezeilen, weitere Absätze und Unterlisten bündig mit dem Text. Maß =
 * Kästchen + Rand + Leerzeichen danach (16 + 4 + ~4 px; am Handy belegt die
 * Checkbox der gelesenen Notiz 24 statt 16 px).
 */
const TASK_ITEM = "task-list-item";
export const isTaskItem = (className: string | undefined): boolean => className?.split(/\s+/).includes(TASK_ITEM) ?? false;
export const TASK_ITEM_INDENT = "pl-6";
export const TASK_BOX_CLASS = "-ml-6 mr-1 h-4 w-4 align-middle";
const READ_ITEM_INDENT = "pl-8 sm:pl-6";
export const READ_BOX_OUTDENT = "-ml-8 sm:-ml-6";
/**
 * Aufgabenlisten (GFM setzt `contains-task-list`), auf dieselbe Zeilenlänge
 * begrenzt wie andere Listen — so steht das Zeichen der Anmerkung rechts bei
 * enger, lockerer und nummerierter Liste in einer Spalte. Einträge ohne
 * Kästchen behalten Punkt bzw. Nummer, ihr Text steht bündig mit dem der
 * Aufgaben: ungeordnet rückt der Eintrag ein (der Punkt steht links davon, in
 * der Kästchen-Spalte), nummeriert nur sein Inhalt (die Nummer bleibt in
 * ihrer Spalte vor den Kästchen).
 */
const TASK_LIST = "contains-task-list";
const isTaskList = (className: string | undefined): boolean => className?.split(/\s+/).includes(TASK_LIST) ?? false;
const UL = "max-w-[75ch] [&>li:not(.task-list-item)]:list-disc";
const OL = "max-w-[75ch] list-decimal pl-6";
const LISTS = {
  plain: { ul: `${UL} [&>li:not(.task-list-item)]:ml-6`, ol: `${OL} [&>li:not(.task-list-item)]:pl-6` },
  read: { ul: `${UL} [&>li:not(.task-list-item)]:ml-8 sm:[&>li:not(.task-list-item)]:ml-6`, ol: `${OL} [&>li:not(.task-list-item)]:pl-8 sm:[&>li:not(.task-list-item)]:pl-6` },
};
/** Klassen einer Aufgabenliste (`read` = gelesene Notiz mit breiterer Checkbox am Handy); null = gewöhnliche Liste. */
export function taskListClass(tag: "ul" | "ol", className: string | undefined, kind: keyof typeof LISTS = "plain"): string | null {
  return isTaskList(className) ? `${LISTS[kind][tag]} ${className}` : null;
}
export const READ_BOX_CLASS = `${READ_BOX_OUTDENT} mr-3 h-4 w-4 align-middle sm:mr-1`;

type Hast = { type: string; tagName?: string; value?: string; position?: { start: { line: number } }; properties?: Record<string, unknown>; children?: Hast[] };

/** Zeile (1-basiert) und Häkchen → eigene Checkbox (z. B. zum Abhaken). */
export type TaskBoxRenderer = (line: number, checked: boolean) => ReactNode;

/** Zusatz unter dem Text einzelner Aufgaben (Vorschlag für die Fälligkeit); nur für diese Zeilen (1-basiert). */
export type TaskNotes = { lines: ReadonlySet<number>; render: (line: number) => ReactNode };

/** Erste Zeile (1-basiert) einer Aufgabenliste → Feld „+ Eintrag“ darunter. */
export type TaskListAddRenderer = (listLine: number) => ReactNode;

const isBox = (c: Hast) => c.type === "element" && c.tagName === "input" && c.properties?.type === "checkbox";

/** Checkbox eines Listeneintrags, falls er eine Aufgabe ist. */
function taskBoxOf(li: Hast): Hast | undefined {
  // Steht in der Liste eine Leerzeile zwischen Einträgen, packt Markdown den
  // Inhalt jedes Eintrags in einen Absatz: Die Checkbox ist dann dessen
  // erstes Kind, nicht mehr ein Kind des <li>.
  const firstElement = li.children?.find((c) => c.type === "element");
  return li.children?.find(isBox) ?? (firstElement?.tagName === "p" ? firstElement.children?.find(isBox) : undefined);
}

export function rehypeTaskLines() {
  const visit = (node: Hast) => {
    for (const child of node.children ?? []) {
      if (child.type === "element" && child.tagName === "li" && child.position) {
        const box = taskBoxOf(child);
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

const TASK_NOTE_ATTR = "data-task-note";
/** Was im Eintrag nach dem Text der Aufgabe kommt. */
const BLOCKS = new Set(["ul", "ol", "p", "pre", "blockquote", "table", "details", "div", "h1", "h2", "h3", "h4", "h5", "h6", "hr"]);

/** Platzhalter direkt hinter dem Text der genannten Aufgaben, vor Unterpunkten. Läuft nach rehypeTaskLines. */
export function rehypeTaskNotes({ lines }: { lines: ReadonlySet<number> }) {
  const visit = (node: Hast) => {
    for (const child of node.children ?? []) {
      const box = child.tagName === "li" ? taskBoxOf(child) : undefined;
      const line = Number(box?.properties?.dataTaskLine);
      if (box && lines.has(line)) {
        const text = child.children!.includes(box) ? child : child.children!.find((c) => c.type === "element")!;
        const end = text.children!.findIndex((c) => c.type === "element" && BLOCKS.has(c.tagName ?? ""));
        text.children!.splice(end < 0 ? text.children!.length : end, 0, { type: "element", tagName: "span", properties: { dataTaskNote: line }, children: [] });
      }
      visit(child);
    }
  };
  return (tree: Hast) => visit(tree);
}

/** Attribut am <details> des Archivs; Wert = Quellzeile der Liste (stabil beim Abhaken). */
export const TASK_ARCHIVE_ATTR = "data-task-archive";

/** Attribut des Platzhalters für „+ Eintrag“; Wert = Quellzeile der Liste. */
export const TASK_LIST_ADD_ATTR = "data-task-list-add";

const isList = (n: Hast) => n.type === "element" && (n.tagName === "ul" || n.tagName === "ol");
const hasDirectTask = (list: Hast) => (list.children ?? []).some((c) => c.type === "element" && c.tagName === "li" && taskBoxOf(c) !== undefined);

/**
 * Merkt an jeder Aufgabenliste (mindestens ein direkter Eintrag mit
 * Checkbox), die nicht selbst in einer Aufgabenliste steckt, ihre Quellzeile
 * vor: Darunter kommt das Feld „+ Eintrag“, das an die oberste Ebene dieser
 * Liste anhängt. Unterlisten bekommen kein eigenes Feld; Listen ohne
 * Checkbox auch nicht. Den Platzhalter setzt rehypeTaskArchive (zwischen
 * offene Einträge und Archiv). Läuft nach rehype-sanitize, setzt nur Zahlen.
 */
export function rehypeTaskListAdd() {
  const visit = (node: Hast, inTaskList: boolean) => {
    for (const child of node.children ?? []) {
      let inside = inTaskList;
      if (isList(child) && child.position && hasDirectTask(child)) {
        if (!inTaskList) child.properties = { ...child.properties, dataTaskListAdd: child.position.start.line };
        inside = true;
      }
      visit(child, inside);
    }
  };
  return (tree: Hast) => visit(tree, false);
}

/**
 * Archiv erledigter Aufgaben (nur Anzeige, der Text bleibt unverändert): In
 * jeder ungeordneten Liste wandern die direkten Einträge mit abgehakter
 * Checkbox samt Unterpunkten in eine eigene Liste in
 * `<details><summary>Erledigt (n)</summary>…</details>` direkt hinter der
 * Liste. Nummerierte Listen bleiben, wie sie sind (die Nummern hätten sonst
 * Lücken). Läuft NACH rehypeTaskLines (also nach rehype-sanitize) und erzeugt
 * nur feste Elemente; Nutzertext wird nur umgehängt, nie neu gebildet.
 */
export function rehypeTaskArchive() {
  const visit = (node: Hast) => {
    const children = node.children;
    if (!children) return;
    // Erst die inneren Listen: Ein offener Eintrag behält sein Unterarchiv,
    // ein erledigter nimmt seine Unterpunkte (samt deren Archiv) mit.
    children.forEach(visit);
    for (let i = 0; i < children.length; i++) {
      const list = children[i];
      if (!isList(list) || !list.children) continue;
      // Platzhalter „+ Eintrag“ (rehypeTaskListAdd): unter die offenen Einträge, vor das Archiv.
      const addLine = list.properties?.dataTaskListAdd;
      let add: Hast | null = null;
      if (addLine !== undefined) {
        const { dataTaskListAdd: _drop, ...rest } = list.properties ?? {};
        list.properties = rest;
        add = { type: "element", tagName: "div", properties: { dataTaskListAdd: addLine }, children: [] };
      }
      const done =
        list.tagName === "ul" ? list.children.filter((c) => c.type === "element" && c.tagName === "li" && taskBoxOf(c)?.properties?.checked === true) : [];
      if (done.length === 0) {
        if (add) children.splice(++i, 0, add);
        continue;
      }
      list.children = list.children.filter((c) => !done.includes(c));
      const archive: Hast = {
        type: "element",
        tagName: "details",
        properties: { dataTaskArchive: list.position?.start.line ?? 0 },
        children: [
          { type: "element", tagName: "summary", properties: {}, children: [{ type: "text", value: `Erledigt (${done.length})` }] },
          { type: "element", tagName: "ul", properties: { ...list.properties }, children: done },
        ],
      };
      // Ist nichts Offenes mehr übrig, bleibt nur das Archiv (keine leere Liste).
      const open = list.children.some((c) => c.type === "element" && c.tagName === "li");
      const after = add ? [add, archive] : [archive];
      if (open) {
        children.splice(i + 1, 0, ...after);
        i += after.length;
      } else {
        children.splice(i, 1, ...after);
        i += after.length - 1;
      }
    }
  };
  return (tree: Hast) => visit(tree);
}

export function withTaskBoxes(base: Components, taskBox: TaskBoxRenderer | undefined, taskListAdd?: TaskListAddRenderer, taskNotes?: TaskNotes): Components {
  if (!taskBox) return base;
  return {
    ...base,
    div: ({ node: _n, ...p }) => {
      const line = Number((p as Record<string, unknown>)[TASK_LIST_ADD_ATTR]);
      if (taskListAdd && Number.isInteger(line) && line > 0) return <>{taskListAdd(line)}</>;
      return createElement((base.div ?? "div") as ElementType, p);
    },
    span: ({ node: _n, ...p }) => {
      const line = Number((p as Record<string, unknown>)[TASK_NOTE_ATTR]);
      if (taskNotes && Number.isInteger(line) && line > 0) return <>{taskNotes.render(line)}</>;
      return createElement((base.span ?? "span") as ElementType, p);
    },
    // Klasse nach dem Rest: GFM setzt an Aufgabenzeilen `task-list-item`, das
    // sonst die Hervorhebung des Sprungziels überschriebe.
    li: ({ node: _n, className, ...p }) => <li {...p} className={`my-1 scroll-mt-20 rounded target:bg-accent-50 ${isTaskItem(className) ? READ_ITEM_INDENT : ""} ${className ?? ""}`.trim()} />,
    // Unterlisten rückt schon ihr Eintrag ein (READ_ITEM_INDENT bzw. der Einzug der normalen Liste).
    ul: ({ node: _n, className, ...p }) => {
      const cls = taskListClass("ul", className, "read");
      return cls ? <ul {...p} className={cls} /> : createElement((base.ul ?? "ul") as ElementType, { ...p, className });
    },
    ol: ({ node: _n, className, ...p }) => {
      const cls = taskListClass("ol", className, "read");
      return cls ? <ol {...p} className={cls} /> : createElement((base.ol ?? "ol") as ElementType, { ...p, className });
    },
    details: ({ node: _n, children, ...p }) => {
      const archive = (p as Record<string, unknown>)[TASK_ARCHIVE_ATTR];
      if (archive === undefined) return <details {...p}>{children}</details>;
      // Schlüssel = Liste: Verschwindet ein Archiv, erbte sonst das nächste
      // dessen Zustand (react-markdown zählt Schlüssel je Tag: details-0 …).
      return (
        <TaskArchive key={String(archive)} archive={String(archive)}>
          {children}
        </TaskArchive>
      );
    },
    // Natives Aufklappdreieck bleibt (list-item); Höhe über Innenabstand, am Handy 44 px.
    summary: ({ node: _n, ...p }) => (
      <summary
        className="cursor-pointer select-none rounded py-3 text-sm text-muted hover:text-ink sm:py-1"
        data-testid="task-archive-summary"
        {...p}
      />
    ),
    input: ({ node: _n, ...p }) => {
      const line = Number((p as Record<string, unknown>)["data-task-line"]);
      if (Number.isInteger(line) && line > 0) return <>{taskBox(line, Boolean(p.checked))}</>;
      return <input className={READ_BOX_CLASS} {...p} disabled />;
    },
  };
}
