/**
 * Export als ZIP (docs/komponenten/export.md): Aufbau des Archivs (im
 * Prozess entpackt), umgeschriebene Verweise, bösartige Titel, Rechte,
 * Grenzen, AuditLog, Abbruch.
 */
import { randomBytes } from "node:crypto";
import type { Readable } from "node:stream";

import { beforeAll, describe, expect, it } from "vitest";

import type { Actor } from "@/lib/access/types";
import { createBookmark } from "@/lib/bookmarks/service";
import { createFile } from "@/lib/content/files";
import { createNote } from "@/lib/content/notes";
import { createDiagram } from "@/lib/diagrams/service";
import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import { createExportArchive, ExportAbortedError } from "@/lib/export/archive";
import { assertSafeZipPath } from "@/lib/export/names";
import { buildExportPlan, exportSummary, startExport } from "@/lib/export/service";
import { prisma } from "@/lib/prisma";

import { unzip } from "../support/unzip";

import { hasTestDb, makeProject, makeUser } from "./helpers";

// Kleinstes gültiges PNG (1×1).
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");

async function collect(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

async function exportZip(actor: Actor, input: { projectId: string; topicId?: string | null }) {
  const plan = await buildExportPlan(actor, input, { baseUrl: "https://brain.example.de" });
  const archive = createExportArchive(plan);
  const zip = await unzip(await collect(archive.stream));
  const stats = await archive.done;
  return { plan, zip, stats, text: (p: string) => zip.get(p)?.data.toString("utf8") };
}

/** Relative Ziele aller Markdown-Links/Bilder einer Datei, aufgelöst gegen ihren Ordner. */
function relativeTargets(fromPath: string, markdown: string): string[] {
  const out: string[] = [];
  for (const m of markdown.matchAll(/\]\(([^)\s]+)\)/g)) {
    const href = m[1];
    if (/^[a-z]+:/i.test(href) || href.startsWith("/") || href.startsWith("#")) continue;
    const parts = fromPath.split("/").slice(0, -1);
    for (const seg of href.split("/").map(decodeURIComponent)) {
      if (seg === "..") parts.pop();
      else parts.push(seg);
    }
    out.push(parts.join("/"));
  }
  return out;
}

describe.skipIf(!hasTestDb)("Export als ZIP", () => {
  let owner: Awaited<ReturnType<typeof makeUser>>;
  let project: Awaited<ReturnType<typeof makeProject>>;
  let offen: { id: string; slug: string };
  let geheim: { id: string; slug: string };
  let pngFile: { id: string };
  let secretFile: { id: string };
  let pdf: { id: string };
  let diagram: { id: string };
  let bookmark: { id: string };
  let topicNote: { id: string };

  beforeAll(async () => {
    owner = await makeUser();
    await prisma.user.update({ where: { id: owner.user.id }, data: { name: "Erika Beispiel" } });
    project = await makeProject(owner.user.id, ["geheim", "offen"]);
    geheim = project.topics[0];
    offen = project.topics[1];
    pngFile = await createFile(owner.actor, { projectId: project.id, folder: "Notizen-Anhänge", name: "bild.png", content: PNG });
    pdf = await createFile(owner.actor, { projectId: project.id, folder: "Ordner/Unter", name: "Plan Ä.pdf", content: Buffer.from("%PDF-1.4\n%%EOF\n") });
    await createFile(owner.actor, { projectId: project.id, folder: "ordner", name: "con.txt", content: Buffer.from("reserviert") });
    secretFile = await createFile(owner.actor, { projectId: project.id, topicId: geheim.id, name: "geheim.txt", content: Buffer.from("geheim") });
    diagram = await createDiagram(owner.actor, { projectId: project.id, title: "Ablauf", kind: "MERMAID", content: "graph TD; A-->B" });
    await prisma.diagram.update({ where: { id: diagram.id }, data: { previewPng: PNG } });
    await createDiagram(owner.actor, { projectId: project.id, topicId: offen.id, title: "CON", kind: "EXCALIDRAW", content: '{"type":"excalidraw","elements":[]}' });
    bookmark = await createBookmark(owner.actor, { projectId: project.id, url: "https://example.org/a", title: "Beispiel", description: "Zeile 1\nZeile 2" });
    topicNote = await createNote(owner.actor, { projectId: project.id, topicId: offen.id, title: "Zweite Notiz", content: "Hallo aus dem Topic" });
    await createNote(owner.actor, {
      projectId: project.id,
      title: "../../etc/passwd",
      content: [
        "# Plan",
        `![Bild](/api/files/${pngFile.id}/content)`,
        `[PDF](/verweis/datei/${pdf.id}) [Grafik](/verweis/grafik/${diagram.id}) ![Vorschau](/api/grafiken/${diagram.id}/vorschau)`,
        `[Link](/verweis/link/${bookmark.id}) [Topic-Notiz](/verweis/notiz/${topicNote.id})`,
        `[Geheim](/verweis/datei/${secretFile.id})`,
        "- [ ] Einkaufen morgen",
        "- [x] Erledigt",
        "```",
        `[im Code](/verweis/datei/${pdf.id})`,
        "```",
      ].join("\n"),
    });
    await createNote(owner.actor, { projectId: project.id, title: "Plan", content: "eins" });
    await createNote(owner.actor, { projectId: project.id, title: "plan", content: "zwei" });
    await createNote(owner.actor, { projectId: project.id, topicId: geheim.id, title: "Geheime Notiz", content: "psst" });
    await prisma.repo.create({ data: { projectId: project.id, slug: "werkzeug", name: "Werkzeug", kind: "MIRROR", remoteUrl: "https://example.org/werkzeug.git" } });
  });

  it("baut das Archiv: Notizen mit Kopf, Dateien, Links, Grafiken, Aufgaben, Repos, README", async () => {
    const { zip, text, stats, plan } = await exportZip(owner.actor, { projectId: project.id });
    const names = [...zip.keys()].sort();
    for (const n of names) {
      expect(() => assertSafeZipPath(n)).not.toThrow();
      expect(zip.get(n)!.utf8).toBe(true);
    }
    expect(plan.fileName).toMatch(new RegExp(`^digital-brain-${project.slug}-\\d{4}-\\d{2}-\\d{2}\\.zip$`));
    expect(names).toEqual(
      expect.arrayContaining([
        "README.md",
        "notizen/_.._etc_passwd.md",
        "notizen/Plan.md",
        "notizen/plan (2).md",
        "dateien/Notizen-Anhänge/bild.png",
        "dateien/Ordner/Unter/Plan Ä.pdf",
        "dateien/ordner (2)/_con.txt",
        "grafiken/Ablauf.mmd",
        "grafiken/Ablauf.png",
        "links.md",
        "links.json",
        "aufgaben.md",
        "repos.md",
        "topics/offen/notizen/Zweite Notiz.md",
        "topics/offen/grafiken/_CON.excalidraw",
        "topics/geheim/notizen/Geheime Notiz.md",
        "topics/geheim/dateien/geheim.txt",
      ]),
    );
    // Inhalte unverändert, PNG/PDF nur gespeichert, Text komprimiert.
    expect(zip.get("dateien/Notizen-Anhänge/bild.png")!.data.equals(PNG)).toBe(true);
    expect(zip.get("dateien/Notizen-Anhänge/bild.png")!.compressionMethod).toBe(0);
    expect(zip.get("dateien/Ordner/Unter/Plan Ä.pdf")!.compressionMethod).toBe(0);
    expect(zip.get("notizen/Plan.md")!.compressionMethod).toBe(8);
    expect(text("grafiken/Ablauf.mmd")).toBe("graph TD; A-->B");
    expect(zip.get("grafiken/Ablauf.png")!.data.equals(PNG)).toBe(true);
    expect(JSON.parse(text("topics/offen/grafiken/_CON.excalidraw")!)).toMatchObject({ type: "excalidraw", elements: [] });

    // Kopf der Notiz.
    const note = text("notizen/_.._etc_passwd.md")!;
    expect(note).toMatch(/^---\ntitle: "\.\.\/\.\.\/etc\/passwd"\nid: "[^"]+"\ncreated: "[^"]+"\nupdated: "[^"]+"\nauthor: "Erika Beispiel"\nlast_edited_by: "Erika Beispiel"\nversion: 1\n---\n/);
    expect(note).not.toContain("@test.invalid");

    // Verweise: relativ, Ziel existiert; Link als Adresse; Code unberührt.
    expect(note).toContain("![Bild](../dateien/Notizen-Anh%C3%A4nge/bild.png)");
    expect(note).toContain("[PDF](../dateien/Ordner/Unter/Plan%20%C3%84.pdf)");
    expect(note).toContain("[Grafik](../grafiken/Ablauf.mmd) ![Vorschau](../grafiken/Ablauf.png)");
    expect(note).toContain("[Link](https://example.org/a)");
    expect(note).toContain("[Topic-Notiz](../topics/offen/notizen/Zweite%20Notiz.md)");
    expect(note).toContain(`[im Code](/verweis/datei/${pdf.id})`);
    for (const target of relativeTargets("notizen/_.._etc_passwd.md", note)) expect(zip.has(target), target).toBe(true);

    // Links, Aufgaben, Repos.
    const links = JSON.parse(text("links.json")!);
    expect(links).toEqual([expect.objectContaining({ id: bookmark.id, url: "https://example.org/a", title: "Beispiel", description: "Zeile 1\nZeile 2" })]);
    expect(links[0]).not.toHaveProperty("contentText");
    expect(text("links.md")).toContain("- [Beispiel](https://example.org/a)");
    const tasks = text("aufgaben.md")!;
    expect(tasks).toContain("## Offen (1)");
    expect(tasks).toContain("- [ ] Einkaufen");
    expect(tasks).toContain("## Erledigt (1)");
    for (const target of relativeTargets("aufgaben.md", tasks)) expect(zip.has(target), target).toBe(true);
    // Wie die Repo-Seiten: AUTH_URL vor der Adresse der Anfrage.
    const base = (process.env.AUTH_URL || "https://brain.example.de").replace(/\/+$/, "");
    expect(text("repos.md")).toContain(`${base}/git/${project.slug}/werkzeug.git`);

    // README: Zahlen und Verweis-Statistik.
    const readme = text("README.md")!;
    expect(readme).toContain("- Notizen: 5");
    expect(readme).toContain("- Dateien: 4");
    expect(stats.rewritten).toBe(7);
    expect(stats.unresolved).toBe(0);
    expect(stats.missingFiles).toEqual([]);
  });

  it("VIEWER mit Topic-Rolle NONE: Topic fehlt, Verweis darauf bleibt unverändert und wird gezählt", async () => {
    const viewer = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: geheim.id, userId: viewer.user.id, role: "NONE" } });
    const { zip, text, stats, plan } = await exportZip(viewer.actor, { projectId: project.id });
    expect([...zip.keys()].some((n) => n.startsWith("topics/geheim/"))).toBe(false);
    expect([...zip.keys()].some((n) => n.startsWith("topics/offen/"))).toBe(true);
    expect(plan.counts.topics).toBe(1);
    expect(text("notizen/_.._etc_passwd.md")).toContain(`[Geheim](/verweis/datei/${secretFile.id})`);
    expect(stats.unresolved).toBe(1);
    expect(text("README.md")).toContain("1 Verweis(e) zeigen auf Inhalte, die nicht im Export liegen");
    // Das Topic selbst ist für ihn unsichtbar.
    await expect(buildExportPlan(viewer.actor, { projectId: project.id, topicId: geheim.id })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("nur Topic-Recht: Projekt-Wurzel fehlt, Topic-Export als eigene Wurzel", async () => {
    const member = await makeUser();
    await prisma.topicMember.create({ data: { topicId: offen.id, userId: member.user.id, role: "VIEWER" } });
    const whole = await exportZip(member.actor, { projectId: project.id });
    expect(whole.plan.rootOmitted).toBe(true);
    expect([...whole.zip.keys()].filter((n) => !n.startsWith("topics/offen/") && n !== "README.md")).toEqual([]);
    expect(whole.text("README.md")).toContain("Inhalte direkt am Projekt");

    const single = await exportZip(member.actor, { projectId: project.id, topicId: offen.id });
    expect(single.plan.fileName).toMatch(new RegExp(`^digital-brain-${project.slug}-offen-`));
    expect([...single.zip.keys()].sort()).toEqual(["README.md", "grafiken/_CON.excalidraw", "notizen/Zweite Notiz.md"]);
  });

  it("Fremder bekommt 404, API-Key wird abgelehnt", async () => {
    const stranger = await makeUser();
    await expect(buildExportPlan(stranger.actor, { projectId: project.id })).rejects.toBeInstanceOf(NotFoundError);
    await expect(buildExportPlan(stranger.actor, { projectId: project.id, topicId: offen.id })).rejects.toBeInstanceOf(NotFoundError);
    const keyActor: Actor = { kind: "apiKey", userId: owner.user.id, userRole: "USER", apiKeyId: "k", scopes: [{ projectId: project.id, access: "READ" }] };
    await expect(buildExportPlan(keyActor, { projectId: project.id })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(exportSummary(keyActor, { projectId: project.id })).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("Grenzen: verständliche Meldung vor dem Start, kein AuditLog", async () => {
    const summary = await exportSummary(owner.actor, { projectId: project.id }, { limits: { maxBytes: 10, maxEntries: 100_000 } });
    expect(summary.problem).toMatch(/höchstens 10 B\)\. Exportiere die Topics bitte einzeln\./);
    const entries = await exportSummary(owner.actor, { projectId: project.id, topicId: offen.id }, { limits: { maxBytes: 1e12, maxEntries: 2 } });
    expect(entries.problem).toMatch(/Einträge/);
    expect(entries.problem).not.toMatch(/einzeln/);
    const before = await prisma.auditLog.count({ where: { action: "export.create", projectId: project.id } });
    await expect(startExport(owner.actor, { projectId: project.id }, { limits: { maxBytes: 10, maxEntries: 10 } })).rejects.toBeInstanceOf(ValidationError);
    expect(await prisma.auditLog.count({ where: { action: "export.create", projectId: project.id } })).toBe(before);
    const ok = await exportSummary(owner.actor, { projectId: project.id });
    expect(ok.problem).toBeNull();
    expect(ok.counts).toMatchObject({ notes: 5, files: 4, bookmarks: 1, diagrams: 2, repos: 1, topics: 2 });
  });

  it("AuditLog je Export", async () => {
    await startExport(owner.actor, { projectId: project.id, topicId: offen.id });
    const entry = await prisma.auditLog.findFirst({ where: { action: "export.create", topicId: offen.id }, orderBy: { createdAt: "desc" } });
    expect(entry).toMatchObject({ userId: owner.user.id, channel: "WEB", entityType: "Topic", entityId: offen.id });
  });

  it("Abbruch: hört sofort auf und schließt die offene Datei", async () => {
    const big = await makeProject(owner.user.id);
    // Zufallsdaten lassen sich nicht komprimieren; .bin wird deflated (Arbeit für zlib).
    await createFile(owner.actor, { projectId: big.id, name: "gross.bin", content: randomBytes(24 * 1024 * 1024) });
    await createFile(owner.actor, { projectId: big.id, name: "danach.bin", content: randomBytes(1024) });
    const plan = await buildExportPlan(owner.actor, { projectId: big.id });
    const controller = new AbortController();
    const opened: Readable[] = [];
    const archive = createExportArchive(plan, { signal: controller.signal, onStreamOpened: (s) => opened.push(s) });
    let received = 0;
    await new Promise<void>((resolve) => {
      archive.stream.on("data", (c: Buffer) => {
        received += c.length;
        if (received > 1024 * 1024 && !controller.signal.aborted) {
          controller.abort();
          resolve();
        }
      });
    });
    await expect(archive.done).rejects.toBeInstanceOf(ExportAbortedError);
    // Das Zerstören läuft asynchron nach; warten statt fester Pause.
    await expect.poll(() => archive.stream.destroyed && opened.every((s) => s.destroyed), { timeout: 5000, interval: 10 }).toBe(true);
    expect(opened.length).toBe(1);
    expect(received).toBeLessThan(24 * 1024 * 1024);
  });

  it("Abbruch durch den Abnehmer (Stream zerstört) wirkt genauso", async () => {
    const plan = await buildExportPlan(owner.actor, { projectId: project.id });
    const archive = createExportArchive(plan);
    archive.stream.destroy();
    await expect(archive.done).rejects.toBeInstanceOf(ExportAbortedError);
  });
});
