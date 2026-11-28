import { describe, expect, it } from "vitest";

import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import { createRepo, getRepo, moveRepo } from "@/lib/git/service";
import { prisma } from "@/lib/prisma";
import { audienceOf } from "@/lib/realtime/audience";
import { subscribeEvents, type RealtimeEnvelope } from "@/lib/realtime/events";

import { hasTestDb, makeProject, makeUser } from "./helpers";

describe.skipIf(!hasTestDb)("Repos zwischen Topics verschieben (moveRepo)", () => {
  it("Rechte an Quelle und Ziel, nur im Projekt, Chunks und Audit, Git-Adresse bleibt", async () => {
    const { user: owner, actor } = await makeUser();
    const { actor: editor } = await makeUser();
    const { actor: stranger } = await makeUser();
    const project = await makeProject(owner.id, ["quelle", "ziel"]);
    const [quelle, ziel] = project.topics;
    const other = await makeProject(owner.id, ["fremd"]);
    // editor: EDITOR an „quelle“, nur VIEWER an „ziel“
    await prisma.projectMember.create({ data: { projectId: project.id, userId: editor.userId, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: quelle.id, userId: editor.userId, role: "EDITOR" } });

    const repo = await createRepo(actor, { kind: "HOSTED", projectId: project.id, topicId: quelle.id, name: "Werkzeug" });
    expect(repo.topicId).toBe(quelle.id);
    await prisma.chunk.create({
      data: { sourceType: "REPO", sourceId: repo.id, sourcePath: "README.md", projectId: project.id, topicId: quelle.id, position: 0, content: "x" },
    });

    await expect(moveRepo(editor, repo.id, { topicId: ziel.id })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(moveRepo(stranger, repo.id, { topicId: ziel.id })).rejects.toBeInstanceOf(NotFoundError);
    await expect(moveRepo(actor, repo.id, { topicId: other.topics[0].id })).rejects.toBeInstanceOf(ValidationError);
    await expect(moveRepo(actor, repo.id, { topicId: "gibt-es-nicht" })).rejects.toBeInstanceOf(ValidationError);
    expect((await getRepo(actor, repo.id)).topicId).toBe(quelle.id);

    const seen: RealtimeEnvelope[] = [];
    const sub = subscribeEvents({ log: () => undefined });
    sub.on("repo.moved", (e) => void seen.push(e));
    await new Promise((r) => setTimeout(r, 500));
    try {
      const moved = await moveRepo(actor, repo.id, { topicId: ziel.id });
      expect(moved.topicId).toBe(ziel.id);
      expect(moved.topicSlug).toBe("ziel");
      expect(moved.gitPath).toBe(repo.gitPath);
      expect(moved.slug).toBe(repo.slug);
      const chunks = await prisma.chunk.findMany({ where: { sourceType: "REPO", sourceId: repo.id } });
      expect(chunks.map((c) => c.topicId)).toEqual([ziel.id]);
      const log = await prisma.auditLog.findFirst({ where: { action: "repo.move", entityId: repo.id } });
      expect(log?.details).toEqual({ fromTopicId: quelle.id, toTopicId: ziel.id });
      await expect.poll(() => seen.filter((e) => (e.data as { repoId: string }).repoId === repo.id).length, { timeout: 5000 }).toBe(2);
      const mine = seen.filter((e) => (e.data as { repoId: string }).repoId === repo.id);
      expect(mine.map((e) => (e.data as { topicId: string | null }).topicId)).toEqual([quelle.id, ziel.id]);
      expect(await audienceOf(mine[1])).toEqual({ scope: { projectId: project.id, topicId: ziel.id } });
    } finally {
      await sub.close();
    }

    // Ans Projekt (ohne Topic) und gleicher Ort = keine Änderung
    expect((await moveRepo(actor, repo.id, { topicId: null })).topicId).toBeNull();
    expect((await moveRepo(actor, repo.id, { topicId: null })).topicId).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: "repo.move", entityId: repo.id } })).toBe(2);
    // Editor ohne Recht am Projekt selbst darf nicht dorthin verschieben
    await prisma.topicMember.create({ data: { topicId: ziel.id, userId: editor.userId, role: "EDITOR" } });
    await moveRepo(actor, repo.id, { topicId: quelle.id });
    await expect(moveRepo(editor, repo.id, { topicId: null })).rejects.toBeInstanceOf(AccessDeniedError);
    expect((await moveRepo(editor, repo.id, { topicId: ziel.id })).topicId).toBe(ziel.id);
  });
});
