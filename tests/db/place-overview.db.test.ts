/**
 * Übersicht von Projekt und Topic (components/places/place-overview.tsx):
 * „Offene Aufgaben“ zeigt dieselbe Zeile wie die übrigen Aufgabenlisten —
 * ohne doppeltes Zeitwort, überfällig markiert, mit Weg in die Aufgabe und
 * abhakbar nur mit Schreibrecht.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { PlaceActivity } from "@/components/places/place-overview";
import type { Actor } from "@/lib/access";
import { createNote } from "@/lib/content/notes";
import { addDays, formatIsoDate, zonedDate } from "@/lib/dates/zone";
import { prisma } from "@/lib/prisma";

import { hasTestDb, makeProject, makeUser } from "./helpers";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/" }));

const render = async (actor: Actor, projectId: string, topicId?: string) =>
  renderToStaticMarkup(await PlaceActivity({ actor, projectId, topicId, tasksHref: "/x", createBase: null }));
const box = (html: string) => html.match(/<input[^>]*data-testid="task-checkbox"[^>]*>/)?.[0] ?? "";

describe.skipIf(!hasTestDb)("Offene Aufgaben der Projekt- und Topic-Übersicht", () => {
  it("Zeile wie in den Aufgabenlisten; Checkbox gesperrt ohne Schreibrecht", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id, ["garten"]);
    const topicId = project.topics[0].id;
    const viewer = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    const note = await createNote(actor, { projectId: project.id, topicId, title: "Beete", content: "- [ ] Gießen @heute\n" });
    const task = await prisma.task.findFirstOrThrow({ where: { noteId: note.id } });
    // Gestern geschrieben: „heute“ im Text ist inzwischen falsch.
    const yesterday = formatIsoDate(addDays(zonedDate(new Date()), -1));
    await prisma.task.update({ where: { id: task.id }, data: { dueDate: new Date(`${yesterday}T00:00:00.000Z`) } });

    const html = await render(actor, project.id);
    expect(html).toMatch(/data-testid="task-text"[^>]*>Gießen</);
    expect(html).toContain('data-group="overdue"');
    expect(html).toContain("überfällig");
    expect(html).toContain(`href="/aufgaben/${task.id}"`);
    // Projekt-Ebene nennt das Topic, Topic-Ebene nicht.
    expect(html).toContain("garten · Beete");
    expect(await render(actor, project.id, topicId)).not.toContain("garten · Beete");

    expect(box(html)).not.toBe("");
    expect(box(html)).not.toContain(' disabled=""');
    expect(box(await render(viewer.actor, project.id))).toContain(' disabled=""');
  });
});
