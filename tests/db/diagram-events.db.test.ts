import { describe, expect, it } from "vitest";

import { createDiagram, deleteDiagram, moveDiagram, renameDiagram, restoreDiagramVersion, setDiagramPreview, updateDiagramContent } from "@/lib/diagrams/service";
import { audienceOf } from "@/lib/realtime/audience";
import { subscribeEvents, type RealtimeEnvelope } from "@/lib/realtime/events";

import { hasTestDb, makeProject, makeUser } from "./helpers";

describe.skipIf(!hasTestDb)("Live-Aktualisierung: Ereignisse der Grafiken", () => {
  it("anlegen, ändern, wiederherstellen, umbenennen, verschieben, löschen — nur Art, Ids, Version und Ort", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, ["a", "b"]);
    const [a, b] = project.topics;
    const seen: RealtimeEnvelope[] = [];
    const sub = subscribeEvents({ log: () => undefined });
    sub.on("*", (e) => {
      const d = e.data as { projectId?: string };
      if (e.type.startsWith("diagram.") && d.projectId === project.id) seen.push(e);
    });
    await new Promise((r) => setTimeout(r, 500));
    try {
      const d = await createDiagram(actor, { projectId: project.id, topicId: a.id, title: "Geheimer Titel", kind: "MERMAID", content: "graph TD\n  geheim-->x" });
      await updateDiagramContent(actor, d.id, { content: "graph TD\n  geheimer-->y", baseVersion: 1 });
      await updateDiagramContent(actor, d.id, { content: "graph TD\n  geheimer-->y" }); // keine Änderung → kein Ereignis
      await setDiagramPreview(actor, d.id, null); // nur Vorschau → kein Ereignis
      await restoreDiagramVersion(actor, d.id, 1);
      await renameDiagram(actor, d.id, "Anderer geheimer Titel");
      await moveDiagram(actor, d.id, b.id);
      await deleteDiagram(actor, d.id);

      await expect.poll(() => seen.length, { timeout: 5000 }).toBe(7);
      const P = project.id;
      expect(seen.map((e) => [e.type, e.data])).toEqual([
        ["diagram.created", { diagramId: d.id, projectId: P, topicId: a.id, version: 1 }],
        ["diagram.updated", { diagramId: d.id, projectId: P, topicId: a.id, version: 2 }],
        ["diagram.updated", { diagramId: d.id, projectId: P, topicId: a.id, version: 3 }],
        ["diagram.updated", { diagramId: d.id, projectId: P, topicId: a.id, version: 3 }],
        ["diagram.moved", { diagramId: d.id, projectId: P, topicId: a.id }],
        ["diagram.moved", { diagramId: d.id, projectId: P, topicId: b.id }],
        ["diagram.deleted", { diagramId: d.id, projectId: P, topicId: b.id }],
      ]);
      expect(JSON.stringify(seen)).not.toMatch(/geheim/i);
      expect(await audienceOf(seen[0])).toEqual({ scope: { projectId: P, topicId: a.id } });
    } finally {
      await sub.close();
    }
  });
});
