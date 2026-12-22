/**
 * Stichworte aus dem vorhandenen Text übernehmen (Knopf in den
 * Projekt-Einstellungen, docs/komponenten/stichworte.md): „#wort“ und
 * „Stichworte: …“ in allen Notizen und Link-Beschreibungen eines Projekts,
 * die der Verwalter lesen darf. Neue Texte erkennt das Speichern ohnehin;
 * das hier holt den Bestand nach, ausdrücklich statt als Massenlauf beim
 * Update — der Eigentümer entscheidet je Projekt.
 *
 * Rechte: Projektverwaltung, nicht im Archiv (`requireProjectManager`,
 * lib/access). Inhalt und Versionen bleiben unverändert; ein AuditLog-Eintrag
 * `tag.adopt` am Projekt nennt die Zahlen.
 */
import { readableWhere, requireProjectManager, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import type { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";

import { syncTextTags } from "./service";

/** Je Transaktion so viele Quellen. */
const BATCH = 100;
/** Obergrenze je Art und Lauf (Schutz vor sehr großen Projekten; darüber meldet `more` den Rest). */
export const ADOPT_MAX_SOURCES = 5000;

export type AdoptResult = { notes: number; links: number; changed: number; more: boolean };

export async function adoptTextTags(actor: Actor, projectId: string): Promise<AdoptResult> {
  const view = await requireProjectManager(actor, projectId);
  const readable = await readableWhere(actor, { projectId: view.project.id });
  const where = { AND: [readable, { projectId: view.project.id }] };
  // Nur Quellen mit „#“ oder „:“ — die übrigen können nichts beitragen.
  const [notes, links] = await Promise.all([
    prisma.note.findMany({
      where: { AND: [where as Prisma.NoteWhereInput, { OR: [{ content: { contains: "#" } }, { content: { contains: ":" } }] }] },
      select: { id: true, projectId: true, topicId: true, content: true },
      orderBy: { id: "asc" },
      take: ADOPT_MAX_SOURCES,
    }),
    prisma.bookmark.findMany({
      where: { AND: [where as Prisma.BookmarkWhereInput, { OR: [{ description: { contains: "#" } }, { description: { contains: ":" } }] }] },
      select: { id: true, projectId: true, topicId: true, description: true },
      orderBy: { id: "asc" },
      take: ADOPT_MAX_SOURCES,
    }),
  ]);
  let changed = 0;
  const jobs = [
    ...notes.map((n) => ({ type: "NOTE" as const, source: n, text: n.content })),
    ...links.map((b) => ({ type: "BOOKMARK" as const, source: b, text: b.description })),
  ];
  for (let i = 0; i < jobs.length; i += BATCH) {
    const part = jobs.slice(i, i + BATCH);
    changed += await prisma.$transaction(async (tx) => {
      let n = 0;
      for (const j of part) if (await syncTextTags(tx, j.type, j.source, j.text)) n++;
      return n;
    });
  }
  await audit({
    actor,
    action: "tag.adopt",
    entityType: "Project",
    entityId: view.project.id,
    projectId: view.project.id,
    details: { notes: notes.length, links: links.length, changed },
  });
  return { notes: notes.length, links: links.length, changed, more: notes.length >= ADOPT_MAX_SOURCES || links.length >= ADOPT_MAX_SOURCES };
}
