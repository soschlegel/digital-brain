/**
 * Anmerkungen einer Notiz als Text für den Suchindex der Notiz
 * (lib/content/sources.ts). Eigene Datei ohne Dienste: remarks.ts stößt die
 * Indexierung an, die ihrerseits die Quellen lädt — sonst ein Ringimport.
 *
 * Der Weg zurück (Treffer → Aufgabe) geht über den Überschriftenpfad des
 * Abschnitts: „… › Anmerkungen zu Aufgaben › <Wortlaut der Aufgabe>“. So
 * steht keine Aufgaben-Id im Index, die veralten könnte.
 */
import { prisma } from "@/lib/prisma";

import { ORPHAN_REMARKS_ANCHOR, taskDetailHref } from "./links";

export const REMARKS_HEADING = "Anmerkungen zu Aufgaben";

/** Ebene der Überschrift je Aufgabe im Index-Text. */
const TASK_LEVEL = 3;

/**
 * Stuft Überschriften einer Anmerkung unter die ihrer Aufgabe (# → ####,
 * höchstens Ebene 6; nicht in Codeblöcken). Sonst verließe eine Überschrift
 * im Text den Abschnitt, und Treffer dahinter gehörten scheinbar zur Notiz.
 */
export function nestHeadings(markdown: string): string {
  let fence: string | null = null;
  return markdown
    .split("\n")
    .map((line) => {
      // Dieselben Regeln wie beim Zerlegen (markdownSections in lib/rag/chunk.ts).
      const f = /^\s*(```|~~~)/.exec(line);
      if (f) {
        if (fence === null) fence = f[1];
        else if (f[1] === fence) fence = null;
        return line;
      }
      const h = fence === null ? /^(#{1,6})(?=\s)/.exec(line) : null;
      return h ? "#".repeat(Math.min(6, h[1].length + TASK_LEVEL)) + line.slice(h[1].length) : line;
    })
    .join("\n");
}

/** Abschnitt für den Index-Text der Notiz; "" ohne Anmerkungen (Index bleibt dann wie zuvor). Lädt ohne Rechteprüfung. */
export async function remarksIndexText(noteId: string): Promise<string> {
  const rows = await prisma.taskRemark.findMany({
    where: { noteId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { taskText: true, content: true },
  });
  if (rows.length === 0) return "";
  return `\n\n## ${REMARKS_HEADING}\n\n${rows.map((r) => `${"#".repeat(TASK_LEVEL)} ${r.taskText}\n\n${nestHeadings(r.content)}`).join("\n\n")}\n`;
}

/** Wie das Zerlegen eine Überschrift liest: ohne Rand und schließende Rauten. */
const headingKey = (s: string) => s.replace(/\s*#*\s*$/, "").trim();

/** Wortlaut der Aufgabe, wenn der Abschnitt aus den Anmerkungen einer Notiz stammt. */
export function remarkTaskOfHeading(heading: readonly string[] | undefined): string | null {
  const at = heading?.lastIndexOf(REMARKS_HEADING) ?? -1;
  return at >= 0 ? (heading![at + 1] ?? null) : null;
}

/** Fundstelle in einer Anmerkung: Aufgabe (Id null = verwaist) und Adresse. */
export type RemarkTarget = { taskId: string | null; taskText: string; href: string };

/**
 * Löst Abschnitte aus Anmerkungen zu ihrer Aufgabe auf (Reihenfolge wie
 * `chunks`). null, wenn der Abschnitt keine Anmerkung ist, ihr Wortlaut sich
 * seit der Indexierung geändert hat oder in der Notiz mehrfach vorkommt —
 * dann führt der Treffer wie bisher zur Notiz. Ohne Rechteprüfung: Die Suche
 * liefert nur Abschnitte lesbarer Notizen.
 */
export async function remarkTargets(chunks: ReadonlyArray<{ noteId: string; noteHref: string; heading?: readonly string[] }>): Promise<Array<RemarkTarget | null>> {
  const texts = chunks.map((c) => remarkTaskOfHeading(c.heading));
  const noteIds = [...new Set(chunks.filter((_, i) => texts[i] !== null).map((c) => c.noteId))];
  if (noteIds.length === 0) return chunks.map(() => null);
  const remarks = await prisma.taskRemark.findMany({ where: { noteId: { in: noteIds } }, select: { noteId: true, taskId: true, taskText: true } });
  return chunks.map((c, i) => {
    const text = texts[i];
    if (text === null) return null;
    const same = remarks.filter((r) => r.noteId === c.noteId && headingKey(r.taskText) === headingKey(text));
    if (same.length !== 1) return null;
    const [r] = same;
    return { taskId: r.taskId, taskText: r.taskText, href: r.taskId ? taskDetailHref(r.taskId) : `${c.noteHref}#${ORPHAN_REMARKS_ANCHOR}` };
  });
}
