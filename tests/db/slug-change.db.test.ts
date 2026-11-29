import { describe, expect, it } from "vitest";

import { countReadableProjectRepos, createRepo } from "@/lib/git/service";
import { prisma } from "@/lib/prisma";

import { hasTestDb, makeProject, makeUser } from "./helpers";

describe.skipIf(!hasTestDb)("Hinweis beim Ändern des Projekt-Kurznamens", () => {
  it("zählt nur Repos, die der Bearbeiter sehen darf (auch in Topics)", async () => {
    const { user: owner, actor } = await makeUser();
    const { user: mgr, actor: manager } = await makeUser();
    const project = await makeProject(owner.id, ["offen", "verborgen"]);
    const [offen, verborgen] = project.topics;
    await prisma.projectMember.create({ data: { projectId: project.id, userId: mgr.id, role: "MANAGER" } });
    // Topic-Rolle NONE verbirgt das Topic auch vor einem Projekt-Manager
    await prisma.topicMember.create({ data: { topicId: verborgen.id, userId: mgr.id, role: "NONE" } });

    expect(await countReadableProjectRepos(actor, project.id)).toBe(0);
    await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: "Am Projekt" });
    await createRepo(actor, { kind: "HOSTED", projectId: project.id, topicId: offen.id, name: "Im Topic" });
    await createRepo(actor, { kind: "HOSTED", projectId: project.id, topicId: verborgen.id, name: "Geheim" });
    const other = await makeProject(owner.id);
    await createRepo(actor, { kind: "HOSTED", projectId: other.id, name: "Fremd" });

    expect(await countReadableProjectRepos(actor, project.id)).toBe(3);
    expect(await countReadableProjectRepos(manager, project.id)).toBe(2);
    const { actor: stranger } = await makeUser();
    expect(await countReadableProjectRepos(stranger, project.id)).toBe(0);
  });
});
