import { describe, expect, it } from "vitest";

import { createDiagram, getDiagram, getDiagramPreview, listDiagramVersions, setDiagramPreview, updateDiagramContent } from "@/lib/diagrams/service";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
const scene = (text: string) =>
  JSON.stringify({ type: "excalidraw", version: 2, elements: [{ id: "t1", type: "text", text, isDeleted: false }], appState: {}, files: {} });

describe.skipIf(!hasTestDb)("Excalidraw-Vorschau nachholen (setDiagramPreview mit Version)", () => {
  it("nur für die passende Version, nur wenn sie fehlt, ohne neue Version und ohne updatedAt zu ändern", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const d = await createDiagram(actor, { projectId: project.id, title: "Skizze", kind: "EXCALIDRAW", content: scene("eins") });
    // Änderung ohne Vorschau (wie über MCP) → Vorschau fehlt
    await updateDiagramContent(actor, d.id, { content: scene("zwei"), baseVersion: 1 });
    const before = await prisma.diagram.findUniqueOrThrow({ where: { id: d.id }, select: { updatedAt: true } });
    expect((await getDiagram(actor, d.id)).hasPreview).toBe(false);

    // Veraltete Version → nicht gespeichert
    expect(await setDiagramPreview(actor, d.id, PNG, { forVersion: 1, onlyIfMissing: true })).toBe(false);
    expect(await getDiagramPreview(actor, d.id)).toBeNull();

    // Passende Version → gespeichert, keine neue Version, updatedAt unverändert
    expect(await setDiagramPreview(actor, d.id, PNG, { forVersion: 2, onlyIfMissing: true })).toBe(true);
    expect(await getDiagramPreview(actor, d.id)).not.toBeNull();
    expect((await listDiagramVersions(actor, d.id)).map((v) => v.version)).toEqual([2, 1]);
    const after = await prisma.diagram.findUniqueOrThrow({ where: { id: d.id }, select: { updatedAt: true, version: true } });
    expect(after.version).toBe(2);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());

    // Schon vorhanden → kein Überschreiben (zweiter Betrachter)
    expect(await setDiagramPreview(actor, d.id, PNG, { forVersion: 2, onlyIfMissing: true })).toBe(false);
  });

  it("Leserecht genügt nicht, Mermaid hat keine PNG-Vorschau, kaputtes PNG wird abgelehnt", async () => {
    const { user: owner, actor } = await makeUser();
    const { user: reader, actor: readerActor } = await makeUser();
    const project = await makeProject(owner.id);
    await prisma.projectMember.create({ data: { projectId: project.id, userId: reader.id, role: "VIEWER" } });
    const ex = await createDiagram(actor, { projectId: project.id, title: "Skizze", kind: "EXCALIDRAW", content: scene("x") });
    await expect(setDiagramPreview(readerActor, ex.id, PNG, { forVersion: 1, onlyIfMissing: true })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setDiagramPreview(actor, ex.id, new Uint8Array([1, 2, 3]), { forVersion: 1 })).rejects.toBeInstanceOf(ValidationError);
    const mm = await createDiagram(actor, { projectId: project.id, title: "Ablauf", kind: "MERMAID" });
    await expect(setDiagramPreview(actor, mm.id, PNG, { forVersion: 1 })).rejects.toBeInstanceOf(ValidationError);
  });
});
