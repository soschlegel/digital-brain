/**
 * Erstauswertung ohne KI (Issue #61) mit Datenbank: Speicherung im
 * Index-Lauf, Vorrang der KI-Kurzfassung, Eckdaten von PDF und Link,
 * Termine mit Merkern und Rechten, Bestandslauf ohne Neuindizierung,
 * Texterkennung mit Schein-Programmen (scripts/ocr-fake/).
 */
import path from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createBookmark } from "@/lib/bookmarks/service";
import { recordSourceCalendarEntry } from "@/lib/calendar/source-entries";
import { createFile } from "@/lib/content/files";
import { insightHook } from "@/lib/insights/hook";
import { RULES_VERSION_KEY, runInsightAnalyze, runInsightBackfill } from "@/lib/insights/backfill";
import { getSourceInsight } from "@/lib/insights/view";
import { getSourceSummary } from "@/lib/llm/summary";
import { runOcrJob } from "@/lib/ocr/run";
import { resetOcrAvailability, OCR_ENABLED_KEY } from "@/lib/ocr/settings";
import { prisma } from "@/lib/prisma";
import { removeIndex, runIndexJob } from "@/lib/rag/indexing";

import { makePdf } from "../support/fixtures";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const fakeEmbed = async (texts: string[]) => texts.map(() => Array.from({ length: 384 }, (_, i) => (i === 0 ? 1 : 0)));
const FAKES = path.resolve("scripts", "ocr-fake");

function index(sourceType: "FILE" | "BOOKMARK", id: string) {
  return runIndexJob(sourceType, id, { embed: fakeEmbed, onLoaded: (loaded) => insightHook(sourceType, id, loaded) });
}

// Zeilen kurz genug für die Seitenbreite des Test-PDFs (sonst schneidet der Auszug ab).
const LETTER = [
  "Die Stadtwerke Musterstadt erhöhen zum 1. März die Preise",
  "für Strom und Gas um durchschnittlich zwölf Prozent.",
  "Grund seien die gestiegenen Beschaffungskosten am Markt,",
  "teilte das Unternehmen am Montag mit.",
  "Die Eigentümerversammlung findet am 12.01.2099 um 18 Uhr statt.",
  "Der Abschlag beträgt künftig EUR 84,50 im Monat,",
  "zahlbar auf DE89 3704 0044 0532 0130 00.",
];

describe.skipIf(!hasTestDb)("Erstauswertung ohne KI", () => {
  const saved: Record<string, string | undefined> = {};
  beforeAll(() => {
    for (const k of ["TESSERACT_BIN", "PDFTOPPM_BIN", "OCR_TEST_PAGES", "INSIGHT_BACKFILL_SPACING_SECONDS"]) saved[k] = process.env[k];
    process.env.TESSERACT_BIN = path.join(FAKES, "tesseract.mjs");
    process.env.PDFTOPPM_BIN = path.join(FAKES, "pdftoppm.mjs");
    resetOcrAvailability();
  });
  afterAll(async () => {
    // Der letzte Test schaltet die Texterkennung aus. Der Schalter gilt für die
    // ganze Testdatenbank und ließe sonst je nach Reihenfolge andere Dateien scheitern.
    await prisma.instanceSetting.deleteMany({ where: { key: OCR_ENABLED_KEY } });
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetOcrAvailability();
  });
  beforeEach(async () => {
    await prisma.instanceSetting.deleteMany({ where: { key: { in: [OCR_ENABLED_KEY, RULES_VERSION_KEY] } } });
  });

  it("PDF: Kurzauszug (RULES), Eckdaten, Termin, Betrag und IBAN — der Auszug steht im selben Index-Lauf im Index", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const file = await createFile(actor, { projectId: project.id, name: "brief.pdf", content: makePdf([LETTER, ["Seite zwei mit weiterem Text der Stadtwerke zum Strom."]]) });
    expect(await index("FILE", file.id)).toMatchObject({ result: "indexed" });

    const summary = await getSourceSummary(actor, "FILE", file.id);
    expect(summary.origin).toBe("RULES");
    expect(summary.summary).toMatch(/^Die Stadtwerke Musterstadt erhöhen/);
    expect(summary.keywords).toContain("Stadtwerke");
    const chunk = await prisma.chunk.findFirst({ where: { sourceType: "FILE", sourceId: file.id, sourcePath: "Automatische Kurzfassung" } });
    expect(chunk?.content).toMatch(/Stadtwerke Musterstadt erhöhen/);

    const v = await getSourceInsight(actor, "FILE", file.id, { now: new Date("2026-12-01T10:00:00Z") });
    expect(v?.facts).toMatchObject({ kind: "pdf", pageCount: 2, language: "de" });
    // (Das Test-PDF kennt kein €-Zeichen.)
    expect(v?.amounts.map((a) => a.text)).toEqual(["EUR 84,50"]);
    expect(v?.ibans).toEqual(["DE89 3704 0044 0532 0130 00"]);
    expect(v?.dates.map((d) => [d.date, d.startTime])).toContainEqual(["2099-01-12", "18:00"]);

    // Zweiter Lauf mit gleichem Text: nichts neu geschrieben.
    const before = await prisma.sourceInsight.findUniqueOrThrow({ where: { sourceType_sourceId: { sourceType: "FILE", sourceId: file.id } } });
    await index("FILE", file.id);
    const after = await prisma.sourceInsight.findUniqueOrThrow({ where: { sourceType_sourceId: { sourceType: "FILE", sourceId: file.id } } });
    expect(after.analyzedAt.getTime()).toBe(before.analyzedAt.getTime());
  });

  it("KI-Kurzfassung hat Vorrang; die regelbasierte bleibt Rückfall", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const file = await createFile(actor, { projectId: project.id, name: "brief.pdf", content: makePdf([LETTER]) });
    await index("FILE", file.id);
    await prisma.sourceSummary.create({ data: { sourceType: "FILE", sourceId: file.id, origin: "LLM", summary: "Kurzfassung vom Sprachmodell.", keywords: ["KI"], generatedAt: new Date() } });
    expect((await getSourceSummary(actor, "FILE", file.id)).origin).toBe("LLM");
    await prisma.sourceSummary.update({ where: { sourceType_sourceId_origin: { sourceType: "FILE", sourceId: file.id, origin: "LLM" } }, data: { summary: null, dismissed: true } });
    expect((await getSourceSummary(actor, "FILE", file.id)).origin).toBe("RULES");
  });

  it("Link: Website, Veröffentlichung, Lesedauer aus dem Abruf; ohne Abruf nur die Website", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const b = await createBookmark(actor, { projectId: project.id, url: "https://news.example.org/artikel/1" });
    await index("BOOKMARK", b.id);
    expect((await getSourceInsight(actor, "BOOKMARK", b.id))?.facts).toMatchObject({ kind: "link", site: "news.example.org" });

    await prisma.bookmark.update({
      where: { id: b.id },
      data: { fetchState: "FETCHED", fetchedAt: new Date(), contentTitle: "Preise steigen", contentText: `${LETTER.join(" ")}\n\n`.repeat(3), contentMeta: { siteName: "Beispiel-Zeitung", published: "2026-11-30T08:00:00.000Z", language: "de-DE" } },
    });
    await index("BOOKMARK", b.id);
    const v = await getSourceInsight(actor, "BOOKMARK", b.id);
    expect(v?.facts).toMatchObject({ kind: "link", site: "Beispiel-Zeitung", published: "2026-11-30T08:00:00.000Z", language: "de", readingMinutes: 1 });
    expect((await getSourceSummary(actor, "BOOKMARK", b.id)).summary).toMatch(/Stadtwerke/);
  });

  it("Termine: Rechte, Merker und „Kein Termin“", async () => {
    const { user, actor } = await makeUser();
    const viewer = await makeUser();
    const stranger = await makeUser();
    const project = await makeProject(user.id);
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    const file = await createFile(actor, { projectId: project.id, name: "einladung.pdf", content: makePdf([LETTER]) });
    await index("FILE", file.id);

    await expect(getSourceInsight(stranger.actor, "FILE", file.id)).rejects.toThrow();
    const v = await getSourceInsight(viewer.actor, "FILE", file.id);
    expect(v?.canEdit).toBe(false);
    const key = v!.dates.find((d) => d.date === "2099-01-12")!.key;

    // Eintragen in den eigenen Kalender: Leserecht genügt; „Kein Termin“ braucht EDITOR.
    await recordSourceCalendarEntry(viewer.actor, { sourceType: "FILE", sourceId: file.id, key, way: "LINK", event: { title: "Versammlung", date: "2099-01-12", allDay: true, durationMinutes: 60, description: "" } });
    expect((await getSourceInsight(viewer.actor, "FILE", file.id))?.dates.find((d) => d.key === key)?.mark?.way).toBe("LINK");
    await expect(recordSourceCalendarEntry(viewer.actor, { sourceType: "FILE", sourceId: file.id, key, way: "DISMISSED" })).rejects.toThrow();
    await recordSourceCalendarEntry(actor, { sourceType: "FILE", sourceId: file.id, key, way: "DISMISSED" });
    expect((await getSourceInsight(actor, "FILE", file.id))?.dates.some((d) => d.key === key)).toBe(false);
    await expect(recordSourceCalendarEntry(actor, { sourceType: "FILE", sourceId: file.id, key: "text:kaputt", way: "DISMISSED" })).rejects.toThrow();

    // Löschen der Quelle räumt Auswertung und Merker mit ab.
    await prisma.$transaction((tx) => removeIndex("FILE", file.id, tx));
    expect(await prisma.sourceInsight.count({ where: { sourceId: file.id } })).toBe(0);
    expect(await prisma.sourceCalendarEntry.count({ where: { sourceId: file.id } })).toBe(0);
  });

  it("Bestandslauf: gestreckt eingereiht, wertet aus ohne Neuindizierung, merkt sich den Regelstand", async () => {
    process.env.INSIGHT_BACKFILL_SPACING_SECONDS = "30";
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const file = await createFile(actor, { projectId: project.id, name: "alt.pdf", content: makePdf([LETTER]) });
    // Bestand simulieren: indexiert, aber noch nie ausgewertet; alle anderen Quellen gelten als erledigt.
    await prisma.job.deleteMany({});
    const now = new Date();
    const n = await runInsightBackfill({}, now);
    expect(n).toBeGreaterThanOrEqual(1);
    const jobs = await prisma.job.findMany({ where: { type: "insight.analyze" }, orderBy: { runAt: "asc" } });
    expect(jobs.length).toBe(n);
    if (jobs.length > 1) expect(jobs[1].runAt.getTime() - jobs[0].runAt.getTime()).toBe(30_000);
    expect(jobs.some((j) => (j.payload as { sourceId: string }).sourceId === file.id)).toBe(true);

    // Wie der Worker: jeder Job für sich. Die Testdatenbank enthält auch
    // Quellen anderer Testdateien, darunter Altlasten (z. B. eine Dateizeile,
    // deren Inhalt nicht in der Ablage liegt → „Dateiinhalt fehlt in der
    // Ablage“). Ein solcher fremder Job endet FAILED und hält den Rest nicht
    // auf — FAILED reiht der Bestandslauf nicht erneut ein. Der Job der
    // eigenen Datei muss gelingen.
    const analyzeAll = async (list: typeof jobs) => {
      for (const j of list) {
        const payload = j.payload as { sourceType: "FILE" | "BOOKMARK"; sourceId: string };
        try {
          await runInsightAnalyze(payload);
          await prisma.job.update({ where: { id: j.id }, data: { status: "DONE" } });
        } catch (err) {
          if (payload.sourceId === file.id) throw err;
          await prisma.job.update({ where: { id: j.id }, data: { status: "FAILED" } });
        }
      }
    };
    await analyzeAll(jobs);
    expect(await prisma.job.count({ where: { type: "rag.index" } })).toBe(0);
    expect(await prisma.sourceSummary.count({ where: { sourceId: file.id, origin: "RULES" } })).toBe(1);

    // Sind es mehr als ein Schub (BACKFILL_BATCH), bleibt nach dem ersten Lauf
    // ein Rest (Issue #112: je nach Reihenfolge der Testdateien 1, 23, …).
    // Deshalb wie der Worker Schub für Schub abarbeiten, bis nichts mehr kommt.
    let rest = await runInsightBackfill({}, now);
    for (let round = 0; rest > 0 && round < 50; round++) {
      await analyzeAll(await prisma.job.findMany({ where: { type: "insight.analyze", status: "PENDING" } }));
      rest = await runInsightBackfill({}, now);
    }
    expect(rest).toBe(0);
    expect((await prisma.instanceSetting.findUnique({ where: { key: RULES_VERSION_KEY } }))?.value).toBeGreaterThanOrEqual(1);
    delete process.env.INSIGHT_BACKFILL_SPACING_SECONDS;
  });

  it("Texterkennung: Scan → Job → erkannter Text → neu indexiert, mit Erstauswertung", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    // Markierung für den Schein-tesseract (erkennt sonst nichts).
    const file = await createFile(actor, { projectId: project.id, name: "scan.pdf", content: Buffer.concat([makePdf([[], []]), Buffer.from("\n% OCR-TEST\n")]) });
    await prisma.job.deleteMany({});
    expect(await index("FILE", file.id)).toMatchObject({ result: "unsupported" });
    const job = await prisma.job.findFirstOrThrow({ where: { type: "ocr.run" } });
    expect(job.payload).toMatchObject({ fileId: file.id, pages: [1, 2] });
    expect((await getSourceInsight(actor, "FILE", file.id))?.facts.scan).toBe(true);

    expect(await runOcrJob(job.payload as { fileId: string; sha256: string; pages?: number[] })).toBe("done");
    await prisma.job.update({ where: { id: job.id }, data: { status: "DONE" } });
    const ocr = await prisma.fileOcr.findUniqueOrThrow({ where: { fileId: file.id } });
    expect(ocr).toMatchObject({ state: "DONE", pagesDone: 2 });
    // Neuer Text → genau ein neuer Index-Job.
    expect(await prisma.job.count({ where: { type: "rag.index", status: "PENDING" } })).toBe(1);

    expect(await index("FILE", file.id)).toMatchObject({ result: "indexed" });
    const chunks = await prisma.chunk.findMany({ where: { sourceType: "FILE", sourceId: file.id } });
    expect(chunks.some((c) => c.content.includes("Erkannter Text aus seite-1.png"))).toBe(true);
    const v = await getSourceInsight(actor, "FILE", file.id, { now: new Date("2026-12-01T10:00:00Z") });
    expect(v?.facts).toMatchObject({ ocr: true });
    expect(v?.facts.scan).toBeUndefined();
    expect(v?.ocr).toMatchObject({ state: "DONE", found: true });
    expect(v?.amounts.map((a) => a.text)).toEqual(["249,90 €"]);
    expect(v?.dates.some((d) => d.date === "2099-01-14")).toBe(true);
    // Kein zweiter Auftrag für denselben Inhalt.
    await prisma.job.deleteMany({});
    await index("FILE", file.id);
    expect(await prisma.job.count({ where: { type: "ocr.run" } })).toBe(0);
  });

  it("Texterkennung ausgeschaltet: kein Auftrag; ein schon eingereihter endet ohne Lauf", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const file = await createFile(actor, { projectId: project.id, name: "foto.png", content: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]) });
    await prisma.instanceSetting.create({ data: { key: OCR_ENABLED_KEY, value: false } });
    await prisma.job.deleteMany({});
    await index("FILE", file.id);
    expect(await prisma.job.count({ where: { type: "ocr.run" } })).toBe(0);
    const f = await prisma.fileEntry.findUniqueOrThrow({ where: { id: file.id } });
    expect(await runOcrJob({ fileId: file.id, sha256: f.sha256 })).toBe("disabled");
    expect(await prisma.fileOcr.count({ where: { fileId: file.id } })).toBe(0);
  });
});
