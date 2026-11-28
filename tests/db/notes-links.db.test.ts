import { describe, expect, it } from "vitest";

import { createNote, searchNoteTitles } from "@/lib/content/notes";
import { prisma } from "@/lib/prisma";

import { hasTestDb, makeProject, makeUser } from "./helpers";

describe.skipIf(!hasTestDb)("Notiz verlinken: Titelsuche", () => {
  it("findet nur lesbare Notizen, eigenes Projekt zuerst, ohne Groß-/Kleinschreibung", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { actor: reader } = await makeUser();
    const tag = Math.random().toString(36).slice(2, 8);
    const a = await makeProject(owner.id, ["geheim"]);
    const b = await makeProject(owner.id);
    const c = await makeProject(owner.id);
    await prisma.projectMember.createMany({
      data: [
        { projectId: a.id, userId: reader.userId, role: "VIEWER" },
        { projectId: b.id, userId: reader.userId, role: "VIEWER" },
      ],
    });
    // Topic „geheim“ in A für den Leser gesperrt
    await prisma.topicMember.create({ data: { topicId: a.topics[0].id, userId: reader.userId, role: "NONE" } });

    await createNote(ownerActor, { projectId: b.id, title: `Plan ${tag} B` });
    await createNote(ownerActor, { projectId: a.id, title: `Plan ${tag} A` });
    await createNote(ownerActor, { projectId: a.id, topicId: a.topics[0].id, title: `Plan ${tag} geheim` });
    await createNote(ownerActor, { projectId: c.id, title: `Plan ${tag} fremd` });

    const hits = await searchNoteTitles(reader, { query: `plan ${tag}`, projectId: b.id });
    expect(hits.map((h) => h.title)).toEqual([`Plan ${tag} B`, `Plan ${tag} A`]);
    expect(hits[0]).toMatchObject({ projectSlug: b.slug, topicSlug: null });

    const all = await searchNoteTitles(ownerActor, { query: `PLAN ${tag}`, projectId: a.id });
    expect(all.map((h) => h.title).slice(0, 2).sort()).toEqual([`Plan ${tag} A`, `Plan ${tag} geheim`]);
    expect(all).toHaveLength(4);
    expect(all.find((h) => h.title.endsWith("geheim"))).toMatchObject({ topicSlug: "geheim" });
  });
});
