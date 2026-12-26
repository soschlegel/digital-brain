/**
 * Anmerkungen einer Notiz als Text für den Suchindex der Notiz
 * (lib/content/sources.ts). Eigene Datei ohne Dienste: remarks.ts stößt die
 * Indexierung an, die ihrerseits die Quellen lädt — sonst ein Ringimport.
 */
import { prisma } from "@/lib/prisma";

export const REMARKS_HEADING = "Anmerkungen zu Aufgaben";

/** Abschnitt für den Index-Text der Notiz; "" ohne Anmerkungen (Index bleibt dann wie zuvor). Lädt ohne Rechteprüfung. */
export async function remarksIndexText(noteId: string): Promise<string> {
  const rows = await prisma.taskRemark.findMany({
    where: { noteId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { taskText: true, content: true },
  });
  if (rows.length === 0) return "";
  return `\n\n## ${REMARKS_HEADING}\n\n${rows.map((r) => `### ${r.taskText}\n\n${r.content}`).join("\n\n")}\n`;
}
