/**
 * Erstauswertung ohne KI (Issue #61) mit Datenbank: Speicherung im
 * Index-Lauf, Vorrang der KI-Kurzfassung, Eckdaten von PDF und Link,
 * Termine mit Merkern und Rechten, Bestandslauf ohne Neuindizierung,
 * Texterkennung mit Schein-Programmen (scripts/ocr-fake/).
 */
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ocrLine } from "@/components/insights/insight-panel";
import { createBookmark } from "@/lib/bookmarks/service";
import { recordSourceCalendarEntry } from "@/lib/calendar/source-entries";
import { createFile, replaceFile } from "@/lib/content/files";
import { insightHook } from "@/lib/insights/hook";
import { setProjectArchived, setTopicArchived } from "@/lib/projects/archive";
import { BACKFILL_BATCH, RULES_VERSION_KEY, runInsightAnalyze, runInsightBackfill, setOcr, type InsightBackfillPayload } from "@/lib/insights/backfill";
import { getSourceInsight } from "@/lib/insights/view";
import { dateKey, RULES_VERSION, type FoundDate } from "@/lib/insights/analyze";
import { getSourceSummary } from "@/lib/llm/summary";
import { AccessDeniedError, ArchivedProjectError, ValidationError } from "@/lib/errors";
import { retryOcr, runOcrJob } from "@/lib/ocr/run";
import { resetOcrAvailability, OCR_ENABLED_KEY } from "@/lib/ocr/settings";
import { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { removeIndex, runIndexJob } from "@/lib/rag/indexing";

import { makePdf, makeTiff } from "../support/fixtures";

import { hasTestDb, makeProject, makeUser, OCR_TIMEOUT } from "./helpers";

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

/**
 * Alle vorhandenen Dateien und Links außer `except` gelten als ausgewertet. Die
 * Testdatenbank wird nie geleert: Ohne das arbeitete der Bestandslauf jede Quelle
 * aller früheren Läufe ab und kam unter Last an die Zeitgrenze (Issue #142).
 */
async function markOthersAnalyzed(except: string[]) {
  for (const [type, table] of [["FILE", Prisma.sql`"FileEntry"`], ["BOOKMARK", Prisma.sql`"Bookmark"`]] as const) {
    await prisma.$executeRaw`
      INSERT INTO "SourceInsight" ("sourceType", "sourceId", "rulesVersion")
      SELECT ${type}::"ChunkSourceType", s."id", ${RULES_VERSION} FROM ${table} s WHERE s."id" <> ALL(${except}::text[])
      ON CONFLICT ("sourceType", "sourceId") DO UPDATE SET "rulesVersion" = GREATEST("SourceInsight"."rulesVersion", EXCLUDED."rulesVersion")`;
  }
}

/**
 * Text, in dem die alte Datumsregel (Stand 1) sechs Termine fand; „erledigt
 * am …“ gilt seit Stand 2 als vergangen. Jahr 2099: unabhängig vom Testtag.
 */
const OLD_LINES: Array<[line: string, text: string, date: string]> = [
  ["Abnahme erledigt am 12.01.2099", "am 12.01.2099", "2099-01-12"],
  ["Prüfung erledigt am 13.01.2099", "am 13.01.2099", "2099-01-13"],
  ["Rückruf erledigt am 14.01.2099", "am 14.01.2099", "2099-01-14"],
  ["Versammlung am 15.01.2099", "am 15.01.2099", "2099-01-15"],
  ["Begehung am 16.01.2099", "am 16.01.2099", "2099-01-16"],
  ["Wartung am 17.01.2099", "am 17.01.2099", "2099-01-17"],
];
const OLD_TEXT = `Die Hausverwaltung hat die Eigentümer über den Stand der Arbeiten am Dach informiert.\n\n${OLD_LINES.map((l) => l[0]).join("\n\n")}`;
const oldDates: FoundDate[] = OLD_LINES.map(([line, text, date]) => ({ key: dateKey(line, text), date, startTime: null, endTime: null, allDay: true, deadline: false, title: line, text, excerpt: line }));
const keyOf = (date: string) => oldDates.find((d) => d.date === date)!.key;

/** Gespeicherte Auswertung auf Regelstand 1 zurücksetzen, wie sie vor dem 22.12.2026 entstand. */
async function storeOldRules(sourceType: "FILE" | "BOOKMARK", sourceId: string) {
  const row = { rulesVersion: 1, sourceHash: "stand-1", facts: {}, dates: oldDates, amounts: [], ibans: [], analyzedAt: new Date("2026-12-10T10:00:00Z") };
  await prisma.sourceInsight.upsert({ where: { sourceType_sourceId: { sourceType, sourceId } }, create: { sourceType, sourceId, ...row }, update: row });
  const sum = { summary: "Alter Kurzauszug.", keywords: ["Alt"] };
  await prisma.sourceSummary.upsert({ where: { sourceType_sourceId_origin: { sourceType, sourceId, origin: "RULES" } }, create: { sourceType, sourceId, origin: "RULES", ...sum }, update: sum });
}

describe.skipIf(!hasTestDb)("Erstauswertung ohne KI", () => {
  const saved: Record<string, string | undefined> = {};
  beforeAll(() => {
    for (const k of ["TESSERACT_BIN", "PDFTOPPM_BIN", "OCR_TEST_PAGES", "INSIGHT_BACKFILL_SPACING_SECONDS"]) saved[k] = process.env[k];
    process.env.TESSERACT_BIN = path.join(FAKES, "tesseract.mjs");
    process.env.PDFTOPPM_BIN = path.join(FAKES, "pdftoppm.mjs");
    resetOcrAvailability();
  });
  afterAll(async () => {
    // Sonst bliebe „Texterkennung aus“ für die nächste Testdatei stehen (Reihenfolge wechselt je Lauf).
    await prisma.instanceSetting.deleteMany({ where: { key: { in: [OCR_ENABLED_KEY, RULES_VERSION_KEY] } } });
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
    // Bestand simulieren: noch nie ausgewertet, zwei Quellen mehr als ein Schub fasst; alles andere gilt als erledigt.
    const links = Array.from({ length: BACKFILL_BATCH + 1 }, (_, i) => `${project.id}-${i}`);
    await prisma.bookmark.createMany({ data: links.map((id, i) => ({ id, projectId: project.id, url: `https://example.org/bestand/${i}`, title: `Link ${i}`, createdById: user.id })) });
    try {
      await markOthersAnalyzed([file.id, ...links]);
      await prisma.job.deleteMany({});
      const now = new Date();
      const pending = () => prisma.job.findMany({ where: { type: "insight.analyze", status: "PENDING" }, orderBy: { runAt: "asc" } });
      const idOf = (j: { payload: unknown }) => (j.payload as { sourceId: string }).sourceId;

      // Erster Schub: voll, gestreckt, die Datei dabei; der Folgelauf steht hinter dem letzten Einzeljob.
      expect(await runInsightBackfill({}, now)).toBe(BACKFILL_BATCH);
      const jobs = await pending();
      expect(jobs.map((j) => j.runAt.getTime() - now.getTime())).toEqual(Array.from({ length: BACKFILL_BATCH }, (_, i) => i * 30_000));
      expect(jobs.map(idOf)).toContain(file.id);
      const next = await prisma.job.findFirstOrThrow({ where: { type: "insight.backfill", status: "PENDING" } });
      expect(next.runAt.getTime() - now.getTime()).toBe(BACKFILL_BATCH * 30_000);

      // Die Datei und einen Link wie der Worker auswerten; für die übrigen Links genügt der Vermerk.
      const link = jobs.map(idOf).find((id) => id !== file.id)!;
      expect(await runInsightAnalyze({ sourceType: "FILE", sourceId: file.id })).toBe("saved");
      expect(await runInsightAnalyze({ sourceType: "BOOKMARK", sourceId: link })).toBe("saved");
      const queued = new Set(jobs.map(idOf));
      const rest = links.filter((id) => !queued.has(id));
      expect(rest).toHaveLength(2);
      await markOthersAnalyzed(rest);
      await prisma.job.updateMany({ where: { id: { in: jobs.map((j) => j.id) } }, data: { status: "DONE", dedupeKey: null } });
      expect(await prisma.job.count({ where: { type: "rag.index" } })).toBe(0);
      expect(await prisma.sourceSummary.count({ where: { sourceId: file.id, origin: "RULES" } })).toBe(1);

      // Zweiter Schub: nur der Rest, noch nicht fertig. Erst wenn nichts mehr kommt, merkt er sich den Stand.
      expect(await runInsightBackfill({}, now)).toBe(2);
      const last = await pending();
      expect(last.map(idOf).sort()).toEqual([...rest].sort());
      expect(await prisma.instanceSetting.count({ where: { key: RULES_VERSION_KEY } })).toBe(0);
      for (const j of last) expect(await runInsightAnalyze(j.payload as { sourceType: "BOOKMARK"; sourceId: string })).toBe("saved");
      await prisma.job.updateMany({ where: { id: { in: last.map((j) => j.id) } }, data: { status: "DONE", dedupeKey: null } });
      expect(await runInsightBackfill({}, now)).toBe(0);
      expect((await prisma.instanceSetting.findUnique({ where: { key: RULES_VERSION_KEY } }))?.value).toBe(RULES_VERSION);
    } finally {
      delete process.env.INSIGHT_BACKFILL_SPACING_SECONDS;
      await prisma.job.deleteMany({});
      await prisma.sourceInsight.deleteMany({ where: { sourceId: { in: links } } });
      await prisma.bookmark.deleteMany({ where: { id: { in: links } } });
    }
  });

  it.each(["FILE", "BOOKMARK"] as const)("neuer Regelstand (%s): eingetragene und verworfene Termine bleiben, unbearbeitete falsche fallen weg", async (type) => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    let id: string;
    if (type === "FILE") id = (await createFile(actor, { projectId: project.id, name: "protokoll.md", content: Buffer.from(OLD_TEXT) })).id;
    else {
      id = (await createBookmark(actor, { projectId: project.id, url: "https://news.example.org/protokoll" })).id;
      await prisma.bookmark.update({ where: { id }, data: { fetchState: "FETCHED", fetchedAt: new Date(), contentTitle: "Protokoll", contentText: OLD_TEXT } });
    }
    await storeOldRules(type, id);
    await prisma.sourceSummary.create({ data: { sourceType: type, sourceId: id, origin: "LLM", summary: "Kurzfassung vom Sprachmodell.", keywords: ["KI"], generatedAt: new Date() } });
    const event = (date: string) => ({ title: "Bestätigt", date, allDay: true, durationMinutes: 60, description: "" });
    const entered = { sourceType: type, sourceId: id, way: "GOOGLE" as const, eventUrl: "https://www.google.com/calendar/event?eid=x", externalId: "x", calendarId: "k" };
    for (const date of ["2099-01-12", "2099-01-15"]) await recordSourceCalendarEntry(actor, { ...entered, key: keyOf(date), event: event(date) });
    for (const date of ["2099-01-13", "2099-01-16"]) await recordSourceCalendarEntry(actor, { sourceType: type, sourceId: id, key: keyOf(date), way: "DISMISSED" });
    const marksBefore = await prisma.sourceCalendarEntry.findMany({ where: { sourceId: id }, orderBy: { key: "asc" } });

    expect(await runInsightAnalyze({ sourceType: type, sourceId: id })).toBe("saved");

    const shown = (await getSourceInsight(actor, type, id))!.dates.map((d) => [d.date, d.mark?.way ?? null, d.mark?.eventUrl ?? null]).sort();
    expect(shown).toEqual([
      ["2099-01-12", "GOOGLE", entered.eventUrl], // erkennt die Regel nicht mehr, steht aber im Kalender
      ["2099-01-15", "GOOGLE", entered.eventUrl],
      ["2099-01-17", null, null], // weiter offen; der 14.01. (unbearbeitet, „erledigt“) ist weg
    ]);
    // Verworfenes bleibt bekannt (sonst käme der Tag als KI-Vorschlag wieder).
    const all = (await getSourceInsight(actor, type, id, { includeDismissed: true }))!.dates;
    expect(all.filter((d) => d.mark?.way === "DISMISSED").map((d) => d.date).sort()).toEqual(["2099-01-13", "2099-01-16"]);
    expect(await prisma.sourceCalendarEntry.findMany({ where: { sourceId: id }, orderBy: { key: "asc" } })).toEqual(marksBefore);

    // Regelbasierter Auszug ersetzt, KI-Kurzfassung unberührt und vorn.
    const rules = await prisma.sourceSummary.findUniqueOrThrow({ where: { sourceType_sourceId_origin: { sourceType: type, sourceId: id, origin: "RULES" } } });
    expect(rules.summary).toMatch(/^Die Hausverwaltung/);
    expect(rules.keywords).not.toContain("Alt");
    expect(await getSourceSummary(actor, type, id)).toMatchObject({ origin: "LLM", summary: "Kurzfassung vom Sprachmodell.", keywords: ["KI"] });

    // Ein weiterer Lauf ändert nichts mehr; verschwindet die Zeile, geht auch der gemerkte Termin.
    expect(await runInsightAnalyze({ sourceType: type, sourceId: id })).toBe("unchanged");
    if (type === "BOOKMARK") {
      await prisma.bookmark.update({ where: { id }, data: { contentText: OLD_TEXT.replace(/^Abnahme.*$/m, "") } });
      await runInsightAnalyze({ sourceType: type, sourceId: id });
      expect((await getSourceInsight(actor, type, id))!.dates.map((d) => d.date).sort()).toEqual(["2099-01-15", "2099-01-17"]);
    }
  });

  it("Bestandslauf: ein gescheiterter Job sperrt die Quelle nur im selben Regelstand", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const file = await createFile(actor, { projectId: project.id, name: "alt.md", content: Buffer.from(OLD_TEXT) });
    await storeOldRules("FILE", file.id);
    await prisma.job.deleteMany({});
    const failed = await prisma.job.create({ data: { type: "insight.analyze", payload: { sourceType: "FILE", sourceId: file.id }, status: "FAILED" } });
    const queued = () => prisma.job.count({ where: { type: "insight.analyze", status: "PENDING", payload: { path: ["sourceId"], equals: file.id } } });
    await runInsightBackfill();
    expect(await queued()).toBe(1);

    await prisma.job.deleteMany({ where: { status: "PENDING" } });
    await prisma.job.update({ where: { id: failed.id }, data: { payload: { sourceType: "FILE", sourceId: file.id, rulesVersion: RULES_VERSION } } });
    await runInsightBackfill();
    expect(await queued()).toBe(0);
    await prisma.job.deleteMany({});
  });

  it("Wiederherstellen von Topic und Projekt zieht dort nur veraltete Auswertungen nach: gestreckt, ohne Neuindizierung", async () => {
    process.env.INSIGHT_BACKFILL_SPACING_SECONDS = "30";
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id, ["archiv", "aktiv"]);
    const other = await makeProject(user.id);
    const topic = project.topics.find((t) => t.slug === "archiv")!;
    const active = project.topics.find((t) => t.slug === "aktiv")!;
    const file = (projectId: string, topicId: string | null, name: string) => createFile(actor, { projectId, topicId, name, content: Buffer.from(OLD_TEXT) });
    const inTopic = await file(project.id, topic.id, "topic.md");
    const inActive = await file(project.id, active.id, "aktiv.md");
    const current = await file(project.id, topic.id, "aktuell.md");
    const direct = await file(project.id, null, "projekt.md");
    const elsewhere = await file(other.id, null, "woanders.md");
    const link = await createBookmark(actor, { projectId: project.id, topicId: topic.id, url: "https://news.example.org/archiv" });
    await prisma.bookmark.update({ where: { id: link.id }, data: { fetchState: "FETCHED", fetchedAt: new Date(), contentTitle: "Protokoll", contentText: OLD_TEXT } });
    for (const f of [inTopic, inActive, direct, elsewhere]) await storeOldRules("FILE", f.id);
    await storeOldRules("BOOKMARK", link.id);
    await runInsightAnalyze({ sourceType: "FILE", sourceId: current.id });
    // Der große Lauf ist durch und hat das Archiv ausgelassen.
    await prisma.instanceSetting.create({ data: { key: RULES_VERSION_KEY, value: RULES_VERSION } });

    type Payload = { projectId?: string; topicId?: string; sourceId: string; sourceType: "FILE" | "BOOKMARK" };
    const jobs = async (type: string) => (await prisma.job.findMany({ where: { type, status: "PENDING" }, orderBy: { runAt: "asc" } })).map((j) => ({ ...j, payload: j.payload as Payload }));
    const now = new Date();

    // Topic: Archivieren stellt nichts ein, Wiederherstellen genau einen Lauf für das Topic.
    await prisma.job.deleteMany({});
    await setTopicArchived(actor, topic.id, true);
    expect(await jobs("insight.backfill")).toEqual([]);
    await setTopicArchived(actor, topic.id, false);
    const [run, ...more] = await jobs("insight.backfill");
    expect(more).toEqual([]);
    expect(run.payload).toEqual({ topicId: topic.id });
    // Ein schon wartender Einzeljob des großen Laufs: Der Ort stellt sich dahinter an.
    const waiting = await prisma.job.create({ data: { type: "insight.analyze", payload: { sourceType: "FILE", sourceId: elsewhere.id }, runAt: new Date(now.getTime() + 60_000) } });
    expect(await runInsightBackfill(run.payload, now)).toBe(2);
    const queued = (await jobs("insight.analyze")).filter((j) => j.id !== waiting.id);
    expect(queued.map((j) => j.payload.sourceId).sort()).toEqual([inTopic.id, link.id].sort());
    expect(queued.map((j) => j.runAt.getTime() - now.getTime())).toEqual([90_000, 120_000]);
    for (const j of queued) expect(await runInsightAnalyze(j.payload)).toBe("saved");
    expect((await getSourceInsight(actor, "FILE", inTopic.id))!.dates.map((d) => d.date)).not.toContain("2099-01-14");
    expect(await prisma.job.count({ where: { type: "rag.index" } })).toBe(0);

    // Projekt: alles dort, was noch alt ist, aber kein weiter archiviertes Topic.
    await storeOldRules("FILE", inTopic.id);
    await setTopicArchived(actor, topic.id, true);
    await setProjectArchived(actor, project.id, true);
    await prisma.job.deleteMany({});
    await setProjectArchived(actor, project.id, false);
    const [projectRun] = await jobs("insight.backfill");
    expect(projectRun.payload).toEqual({ projectId: project.id });
    expect(await runInsightBackfill(projectRun.payload, now)).toBe(2);
    expect((await jobs("insight.analyze")).map((j) => j.payload.sourceId).sort()).toEqual([direct.id, inActive.id].sort());

    // Ein Lauf für einen Ort merkt sich nie den Regelstand des ganzen Bestands.
    await prisma.instanceSetting.deleteMany({ where: { key: RULES_VERSION_KEY } });
    expect(await runInsightBackfill(projectRun.payload, now)).toBe(0);
    expect(await prisma.instanceSetting.count({ where: { key: RULES_VERSION_KEY } })).toBe(0);
    await prisma.job.deleteMany({});
    delete process.env.INSIGHT_BACKFILL_SPACING_SECONDS;
  });

  it("Texterkennung: Scan → Job → erkannter Text → neu indexiert, mit Erstauswertung", OCR_TIMEOUT, async () => {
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

  describe("Seitengrenze der Texterkennung (Issue #167)", OCR_TIMEOUT, () => {
    type OcrPayload = { fileId: string; sha256: string; pages?: number[]; pagesTotal?: number };
    const TEXT = ["Diese Seite hat eine eigene Textebene mit genug Zeichen."];
    let run = 0;
    afterEach(async () => {
      delete process.env.OCR_MAX_PAGES;
      delete process.env.OCR_TEST_EMPTY;
      await prisma.job.deleteMany({});
    });
    /** PDF hochladen und indexieren; liefert den dabei eingestellten Auftrag. */
    const scan = async (pages: string[][]) => {
      const { user, actor } = await makeUser();
      const project = await makeProject(user.id);
      const file = await createFile(actor, { projectId: project.id, name: "scan.pdf", content: Buffer.concat([makePdf(pages), Buffer.from(`\n% OCR-TEST grenze ${++run}\n`)]) });
      await prisma.job.deleteMany({});
      await index("FILE", file.id);
      const job = await prisma.job.findFirstOrThrow({ where: { type: "ocr.run" } });
      const line = async () => ocrLine((await getSourceInsight(actor, "FILE", file.id))!);
      const finish = () => prisma.job.update({ where: { id: job.id }, data: { status: "DONE", dedupeKey: null } });
      return { file, payload: job.payload as OcrPayload, line, finish };
    };
    /** Erste und letzte Seite mit Text, dazwischen acht eingescannte. */
    const mixed = () => [TEXT, ...Array.from({ length: 8 }, () => []), TEXT];

    it("teilweise eingescannt: Hinweis mit der ursprünglichen Seitenzahl, auch nach dem Neuindexieren", async () => {
      process.env.OCR_MAX_PAGES = "3";
      const { file, payload, line, finish } = await scan(mixed());
      expect(payload.pages).toEqual([2, 3, 4]);
      const outcome = await runOcrJob(payload);
      await finish();
      expect(await line()).toBe("Text per Texterkennung gelesen (3 Seiten, regelbasiert ohne KI) — Nur 3 von 8 Seiten ohne Text wurden gelesen.");
      expect(outcome).toBe("partial");
      // Neu indexieren liest denselben Inhalt nicht noch einmal; der Hinweis bleibt.
      await prisma.job.deleteMany({});
      expect(await index("FILE", file.id)).toMatchObject({ result: "indexed" });
      expect(await prisma.job.count({ where: { type: "ocr.run" } })).toBe(0);
      expect(await line()).toContain("Nur 3 von 8 Seiten ohne Text wurden gelesen.");
    });

    it("ganz eingescannt: derselbe Hinweis (die Indexierung gibt auch hier eine Seitenliste mit)", async () => {
      process.env.OCR_MAX_PAGES = "3";
      const { payload, line, finish } = await scan([[], [], [], [], []]);
      expect(await runOcrJob(payload)).toBe("partial");
      await finish();
      expect(await line()).toContain("Nur 3 von 5 Seiten ohne Text wurden gelesen.");
    });

    it("nichts erkannt: Der Hinweis steht trotzdem da, der Rest könnte Text haben", async () => {
      process.env.OCR_MAX_PAGES = "3";
      process.env.OCR_TEST_EMPTY = "1";
      const { payload, line, finish } = await scan(mixed());
      expect(await runOcrJob(payload)).toBe("empty");
      await finish();
      expect(await line()).toBe("Texterkennung: kein Text erkannt. Nur 3 von 8 Seiten ohne Text wurden gelesen.");
    });

    it("Zeitlimit: zählt gegen alle Seiten ohne Text, nicht nur gegen die bis zur Grenze", async () => {
      process.env.OCR_MAX_PAGES = "3";
      const { payload, line, finish } = await scan(mixed());
      // Unter der Mindestrestzeit von einer Sekunde: endet vor der ersten Seite.
      await runOcrJob(payload, { env: { ...process.env, OCR_TIMEOUT_SECONDS: "1" } });
      await finish();
      expect(await line()).toContain("Zeitlimit erreicht: 0 von 8 Seiten erkannt.");
    });

    it("genau an der Grenze und alter Auftrag ohne Gesamtzahl: kein Hinweis, kein Fehler", async () => {
      process.env.OCR_MAX_PAGES = "8";
      const exact = await scan(mixed());
      expect(await runOcrJob(exact.payload)).toBe("done");
      await exact.finish();
      expect(await exact.line()).toBe("Text per Texterkennung gelesen (8 Seiten, regelbasiert ohne KI).");

      process.env.OCR_MAX_PAGES = "3";
      const { payload } = await scan(mixed());
      expect(await runOcrJob({ fileId: payload.fileId, sha256: payload.sha256, pages: payload.pages })).toBe("done");
    });
  });

  describe("Weitere Lesegrenzen (Issue #173)", OCR_TIMEOUT, () => {
    type OcrPayload = { fileId: string; sha256: string; pages?: number[]; pagesTotal?: number };
    const TEXT = ["Diese Seite hat eine eigene Textebene mit genug Zeichen."];
    let run = 0;
    afterEach(async () => {
      for (const k of ["OCR_MAX_PAGES", "OCR_TEST_PAGES", "OCR_TEST_FAIL_PAGES"]) delete process.env[k];
      await prisma.job.deleteMany({});
    });
    const pdf = (pages: string[][]) => Buffer.concat([makePdf(pages), Buffer.from(`\n% OCR-TEST lesen ${++run}\n`)]);
    const upload = async (name: string, content: Buffer, mimeType?: string) => {
      const { user, actor } = await makeUser();
      const project = await makeProject(user.id);
      const file = await createFile(actor, { projectId: project.id, name, content, mimeType });
      await prisma.job.deleteMany({});
      await index("FILE", file.id);
      const line = async () => ocrLine((await getSourceInsight(actor, "FILE", file.id))!);
      return { actor, file, line };
    };
    const ocrJob = async () => {
      const job = await prisma.job.findFirstOrThrow({ where: { type: "ocr.run", status: "PENDING" } });
      await prisma.job.update({ where: { id: job.id }, data: { status: "DONE", dedupeKey: null } });
      return job.payload as OcrPayload;
    };

    it("PDF mit einzelnen eingescannten Seiten: Hinweis, aber keine Texterkennung", async () => {
      const { actor, file, line } = await upload("gemischt.pdf", pdf([TEXT, [], TEXT, [], TEXT]));
      expect(await prisma.job.count({ where: { type: "ocr.run" } })).toBe(0);
      expect(await line()).toBe("2 Seiten ohne Text wurden nicht gelesen (eingescannt oder leer).");
      // Kein Scan: weder Nachholen beim Einschalten noch „Mit KI lesen“.
      const v = (await getSourceInsight(actor, "FILE", file.id))!;
      expect(v.facts.scan).toBeUndefined();
      expect(v.vision).toBeNull();

      expect(await (await upload("eine.pdf", pdf([TEXT, [], TEXT]))).line()).toBe("1 Seite ohne Text wurde nicht gelesen (eingescannt oder leer).");
      expect(await (await upload("voll.pdf", pdf([TEXT, TEXT]))).line()).toBeNull();
    });

    it("schon früher ausgewertet: Der Hinweis kommt mit „Neu indexieren“", async () => {
      const { file, line } = await upload("alt.pdf", pdf([TEXT, [], TEXT]));
      // Wie vor dem Update gespeichert: ohne die neue Angabe, mit anderem Hash.
      await prisma.sourceInsight.update({ where: { sourceType_sourceId: { sourceType: "FILE", sourceId: file.id } }, data: { sourceHash: "alt", facts: { kind: "pdf", pageCount: 3 } } });
      expect(await line()).toBeNull();
      await index("FILE", file.id);
      expect(await line()).toContain("1 Seite ohne Text wurde nicht gelesen");
    });

    it("Foto zu groß oder in einem fremden Format: der wahre Grund statt „wartet“", async () => {
      const big = await upload("gross.jpg", Buffer.alloc(20 * 1024 * 1024 + 1, ++run));
      expect(await prisma.job.count({ where: { type: "ocr.run" } })).toBe(0);
      expect(await big.line()).toBe("Nicht gelesen: Das Bild ist größer als 20 MB.");
      const format = "Nicht gelesen: Dieses Bildformat wird nicht unterstützt (möglich sind PNG, JPEG, TIFF, WebP, BMP und GIF).";
      expect(await (await upload("foto.avif", Buffer.from([0, 1, 2, ++run]))).line()).toBe(format);
      expect(await (await upload("handy.heic", Buffer.from([0, 1, 2, ++run]), "image/heic")).line()).toBe(format);
      // Lesbares Foto und fremde Binärdatei: wie bisher.
      await setOcr((await makeUser("ADMIN")).actor, false);
      expect(await (await upload("klein.jpg", Buffer.from([0, 1, 2, ++run]))).line()).toContain("noch kein erkannter Text");
      expect(await (await upload("archiv.zip", Buffer.from([0, 1, 2, ++run]))).line()).toBeNull();
    });

    it("mehrere unlesbare Seiten: Anzahl und die ersten, neben der Seitengrenze", async () => {
      process.env.OCR_MAX_PAGES = "6";
      process.env.OCR_TEST_FAIL_PAGES = "1,2,4,5";
      const many = await upload("defekt.pdf", pdf(Array.from({ length: 8 }, () => [])));
      expect(await runOcrJob(await ocrJob())).toBe("partial");
      expect(await many.line()).toMatch(/4 Seiten ließen sich nicht lesen \(Seiten 1, 2, 4 und weitere\).*\. Nur 6 von 8 Seiten ohne Text wurden gelesen\.$/);

      process.env.OCR_TEST_FAIL_PAGES = "2";
      const one = await upload("defekt1.pdf", pdf([[], [], []]));
      expect(await runOcrJob(await ocrJob())).toBe("partial");
      expect(await one.line()).toContain("Seite 2 ließ sich nicht lesen: ");
    });

    it("ohne Seitenliste: genau an der Grenze kein Hinweis, darüber mit der Gesamtzahl", async () => {
      process.env.OCR_MAX_PAGES = "3";
      process.env.OCR_TEST_PAGES = "3";
      const exact = await upload("genau.pdf", pdf([[], [], []]));
      const { fileId, sha256 } = await ocrJob();
      expect(await runOcrJob({ fileId, sha256 })).toBe("done");
      expect(await exact.line()).toBe("Text per Texterkennung gelesen (3 Seiten, regelbasiert ohne KI).");

      process.env.OCR_TEST_PAGES = "5";
      const over = await upload("mehr.pdf", pdf([[], [], [], [], []]));
      const p = await ocrJob();
      expect(await runOcrJob({ fileId: p.fileId, sha256: p.sha256 })).toBe("partial");
      expect(await over.line()).toContain("Nur 3 von 5 Seiten wurden gelesen.");

      // Auswertung älter als die Fassung der Datei: Seitenzahl unbekannt, vorsichtiger Wortlaut.
      const stale = await upload("ersetzt.pdf", pdf([[], [], []]));
      const s = await ocrJob();
      await prisma.sourceInsight.update({ where: { sourceType_sourceId: { sourceType: "FILE", sourceId: s.fileId } }, data: { analyzedAt: new Date("2026-01-01T00:00:00Z") } });
      expect(await runOcrJob({ fileId: s.fileId, sha256: s.sha256 })).toBe("partial");
      expect(await stale.line()).toContain("Nur die ersten 3 Seiten wurden gelesen.");
    });

    it("neue Version: Ergebnis der alten Fassung steht nicht mehr da, eine KI-Herkunft bleibt nicht hängen", async () => {
      const { actor, file, line } = await upload("wechsel.pdf", pdf([[], []]));
      await runOcrJob(await ocrJob());
      await prisma.fileOcr.update({ where: { fileId: file.id }, data: { engine: "LLM", endpointName: "Alt", model: "alt" } });
      await replaceFile(actor, file.id, { baseVersion: 1, name: "wechsel.pdf", content: pdf([[], [], []]) });
      await prisma.job.deleteMany({});
      expect(await line()).not.toContain("gelesen");
      await index("FILE", file.id);
      await runOcrJob(await ocrJob());
      expect(await line()).toBe("Text per Texterkennung gelesen (3 Seiten, regelbasiert ohne KI).");
    });

    it("langer Text: vermerkt, dass nur der Anfang ausgewertet ist", async () => {
      const long = "Die Hausverwaltung hat alle Eigentümer über den Stand der Arbeiten informiert.\n\n".repeat(2000);
      const { actor, file } = await upload("lang.txt", Buffer.from(`${long}Zahlbar sind 84,50 EUR.`));
      const v = (await getSourceInsight(actor, "FILE", file.id))!;
      expect(v.amounts).toEqual([]);
      expect(v.facts.partial).toBe(true);
      const short = await upload("kurz.txt", Buffer.from("Zahlbar sind 84,50 EUR."));
      expect((await getSourceInsight(short.actor, "FILE", short.file.id))!.facts.partial).toBeUndefined();
    });
  });

  describe("Einzelne kaputte Seiten und TIFF (Issue #176)", OCR_TIMEOUT, () => {
    type OcrPayload = { fileId: string; sha256: string; pages?: number[]; pagesTotal?: number };
    let run = 0;
    afterEach(async () => {
      for (const k of ["OCR_MAX_PAGES", "OCR_TEST_PAGES", "OCR_TEST_RASTER_FAIL_PAGES", "OCR_TEST_RASTER_NO_FILE_PAGES", "OCR_TEST_RASTER_DAMAGED_PAGES", "OCR_TEST_IMAGE_PAGES", "OCR_TEST_FAIL_PAGES", "OCR_TEST_FAIL"]) delete process.env[k];
      await prisma.job.deleteMany({});
    });
    const upload = async (name: string, content: Buffer) => {
      const { user, actor } = await makeUser();
      const project = await makeProject(user.id);
      const file = await createFile(actor, { projectId: project.id, name, content });
      await prisma.job.deleteMany({});
      await index("FILE", file.id);
      const job = await prisma.job.findFirstOrThrow({ where: { type: "ocr.run", status: "PENDING" } });
      await prisma.job.update({ where: { id: job.id }, data: { status: "DONE", dedupeKey: null } });
      const view = async () => (await getSourceInsight(actor, "FILE", file.id))!;
      const pages = async () => ((await prisma.fileOcr.findUniqueOrThrow({ where: { fileId: file.id } })).pages as Array<{ page: number }>).map((p) => p.page);
      return { actor, project, file, payload: job.payload as OcrPayload, view, pages, line: async () => ocrLine(await view()) };
    };
    const scan = (count: number) => upload("scan.pdf", Buffer.concat([makePdf(Array.from({ length: count }, () => [])), Buffer.from(`\n% OCR-TEST kaputt ${++run}\n`)]));

    it("pdftoppm scheitert an einer Seite: Die anderen bleiben, die Seite steht im Hinweis", async () => {
      process.env.OCR_TEST_RASTER_FAIL_PAGES = "2";
      const s = await scan(4);
      expect(await runOcrJob(s.payload)).toBe("partial");
      expect(await s.pages()).toEqual([1, 3, 4]);
      expect(await s.line()).toBe("Text per Texterkennung gelesen (3 Seiten, regelbasiert ohne KI) — Seite 2 ließ sich nicht lesen: Umwandeln in ein Bild fehlgeschlagen.");
    });

    it("pdftoppm endet ohne Fehler, aber auch ohne Bild: ebenso; die Seitengrenze steht daneben", async () => {
      process.env.OCR_MAX_PAGES = "3";
      process.env.OCR_TEST_RASTER_NO_FILE_PAGES = "1";
      const s = await scan(5);
      expect(await runOcrJob(s.payload)).toBe("partial");
      expect(await s.pages()).toEqual([2, 3]);
      expect(await s.line()).toContain("Seite 1 ließ sich nicht lesen: Umwandeln in ein Bild fehlgeschlagen. Nur 3 von 5 Seiten ohne Text wurden gelesen.");
    });

    it("zerstörte Bilddaten (pdftoppm meldet Fehler, liefert aber ein leeres Bild): Die Seite gilt als unlesbar", async () => {
      process.env.OCR_TEST_RASTER_DAMAGED_PAGES = "2";
      const s = await scan(3);
      expect(await runOcrJob(s.payload)).toBe("partial");
      expect(await s.pages()).toEqual([1, 3]);
      expect(await s.line()).toBe("Text per Texterkennung gelesen (2 Seiten, regelbasiert ohne KI) — Seite 2 ließ sich nicht lesen: Die Seite ist vermutlich beschädigt.");
    });

    it("ohne Seitenliste: Eine kaputte Seite gilt nicht als Ende des PDFs, auch bei unbekannter Seitenzahl", async () => {
      process.env.OCR_TEST_PAGES = "4";
      process.env.OCR_TEST_RASTER_FAIL_PAGES = "2";
      for (const known of [true, false]) {
        const s = await scan(4);
        const { fileId, sha256 } = s.payload;
        if (!known) await prisma.sourceInsight.update({ where: { sourceType_sourceId: { sourceType: "FILE", sourceId: fileId } }, data: { analyzedAt: new Date("2026-01-01T00:00:00Z") } });
        expect(await runOcrJob({ fileId, sha256 })).toBe("partial");
        expect(await s.pages()).toEqual([1, 3, 4]);
        expect(await s.line()).toMatch(/ — Seite 2 ließ sich nicht lesen: Umwandeln in ein Bild fehlgeschlagen\.$/);
      }
    });

    it("keine Seite lässt sich umwandeln: weiterhin fehlgeschlagen, mit Grund", async () => {
      process.env.OCR_TEST_RASTER_FAIL_PAGES = "alle";
      const s = await scan(2);
      expect(await runOcrJob(s.payload)).toBe("failed");
      expect(await s.line()).toBe("Texterkennung fehlgeschlagen: 2 Seiten ließen sich nicht lesen (Seiten 1, 2): Umwandeln in ein Bild fehlgeschlagen.");
    });

    it("TIFF: wird gelesen und durchsuchbar wie ein Foto", async () => {
      const s = await upload("fax.tif", Buffer.concat([Buffer.from([0x49, 0x49, 0x2a, 0x00]), Buffer.from(`OCR-TEST tiff ${++run}`)]));
      expect((await s.view()).imageProblem).toBeNull();
      expect(await runOcrJob(s.payload)).toBe("done");
      expect(await s.line()).toBe("Text per Texterkennung gelesen (1 Seite, regelbasiert ohne KI).");
      expect(await index("FILE", s.file.id)).toMatchObject({ result: "indexed" });

      process.env.OCR_TEST_IMAGE_PAGES = "3";
      const many = await upload("fax3.tiff", Buffer.from(`II*\0OCR-TEST tiff ${++run}`));
      expect(await runOcrJob(many.payload)).toBe("done");
      expect(await many.line()).toBe("Text per Texterkennung gelesen (3 Seiten, regelbasiert ohne KI).");
    });

    it("mehrseitiges TIFF: Seitengrenze mit Hinweis, eine kaputte Seite kostet nur diese (Issue #180)", async () => {
      process.env.OCR_MAX_PAGES = "3";
      const s = await upload("fax.tif", makeTiff(5, `OCR-TEST ${++run}`));
      expect(await runOcrJob(s.payload)).toBe("partial");
      expect(await s.pages()).toEqual([1, 2, 3]);
      expect(await s.line()).toBe("Text per Texterkennung gelesen (3 Seiten, regelbasiert ohne KI) — Nur 3 von 5 Seiten wurden gelesen.");
      await index("FILE", s.file.id);
      const text = (await prisma.chunk.findMany({ where: { sourceType: "FILE", sourceId: s.file.id } })).map((c) => c.content).join("\n");
      expect(text).toContain("Erkannter Text aus Seite 3");

      const exact = await upload("genau.tif", makeTiff(3, `OCR-TEST ${++run}`));
      expect(await runOcrJob(exact.payload)).toBe("done");

      // Seite 2 scheitert, Seite 3 kann tesseract nicht öffnen (endet ohne Meldung).
      process.env.OCR_TEST_FAIL_PAGES = "2";
      process.env.OCR_TEST_IMAGE_PAGES = "2";
      const broken = await upload("kaputt.tif", makeTiff(3, `OCR-TEST ${++run}`));
      expect(await runOcrJob(broken.payload)).toBe("partial");
      expect(await broken.pages()).toEqual([1]);
      expect(await broken.line()).toContain("2 Seiten ließen sich nicht lesen (Seiten 2, 3).");
    });

    it("„Erneut lesen“: nur bei Fehlschlag, mit Bearbeitungsrecht, nicht im Archiv, kein Doppelstart (Issue #180)", async () => {
      process.env.OCR_TEST_RASTER_FAIL_PAGES = "alle";
      // Seite 1 hat eigenen Text: Der neue Lauf bestimmt die Seiten ohne Text selbst.
      const own = ["Diese Seite hat eine eigene Textebene mit genug Zeichen."];
      const s = await upload("scan.pdf", Buffer.concat([makePdf([own, [], [], [], []]), Buffer.from(`\n% OCR-TEST ${++run}\n`)]));
      const { actor, project, file } = s;
      const { user: viewer, actor: viewerActor } = await makeUser();
      await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.id, role: "VIEWER" } });
      expect(await runOcrJob(s.payload)).toBe("failed");
      expect((await s.view()).ocrRetry).toBe(true);
      expect((await getSourceInsight(viewerActor, "FILE", file.id))!.ocrRetry).toBe(false);
      await expect(retryOcr(viewerActor, file.id)).rejects.toBeInstanceOf(AccessDeniedError);
      await expect(retryOcr((await makeUser()).actor, file.id)).rejects.toThrow();

      await setProjectArchived(actor, project.id, true);
      expect((await s.view()).ocrRetry).toBe(false);
      await expect(retryOcr(actor, file.id)).rejects.toBeInstanceOf(ArchivedProjectError);
      await setProjectArchived(actor, project.id, false);
      await prisma.job.deleteMany({});

      // Ausgeschaltet: kein Knopf, und der Dienst sagt, warum.
      await prisma.instanceSetting.create({ data: { key: OCR_ENABLED_KEY, value: false } });
      expect((await s.view()).ocrRetry).toBe(false);
      await expect(retryOcr(actor, file.id)).rejects.toThrow("ausgeschaltet");
      await prisma.instanceSetting.deleteMany({ where: { key: OCR_ENABLED_KEY } });

      const [first, second] = await Promise.all([retryOcr(actor, file.id), retryOcr(actor, file.id)]);
      expect([first, second].filter(Boolean)).toHaveLength(1);
      const jobs = await prisma.job.findMany({ where: { type: "ocr.run" } });
      expect(jobs).toHaveLength(1);
      expect(await prisma.auditLog.count({ where: { action: "ocr.request", entityId: file.id } })).toBe(1);
      const v = await s.view();
      expect([v.ocr?.state, v.ocrRetry]).toEqual(["PENDING", false]);
      // Läuft er schon (Schlüssel gelöst), startet auch kein zweiter.
      await prisma.job.update({ where: { id: jobs[0].id }, data: { status: "RUNNING", dedupeKey: null } });
      expect(await retryOcr(actor, file.id)).toBe(false);
      await prisma.job.update({ where: { id: jobs[0].id }, data: { status: "DONE" } });

      // Ohne `force` bleibt es beim gespeicherten Fehlschlag.
      expect(await runOcrJob(s.payload)).toBe("unchanged");
      delete process.env.OCR_TEST_RASTER_FAIL_PAGES;
      const again = jobs[0].payload as OcrPayload;
      expect(await runOcrJob(again)).toBe("done");
      expect(await s.pages()).toEqual([2, 3, 4, 5]);
      expect((await s.view()).ocrRetry).toBe(false);
      expect(await runOcrJob(again)).toBe("unchanged");
      await expect(retryOcr(actor, file.id)).rejects.toBeInstanceOf(ValidationError);
    });
  });

  describe("„Erneut lesen“, wenn sich keine Seite lesen ließ (Issue #182)", OCR_TIMEOUT, () => {
    type OcrPayload = { fileId: string; sha256: string; pages?: number[]; pagesTotal?: number; force?: boolean };
    let run = 0;
    afterEach(async () => {
      for (const k of ["OCR_TEST_FAIL", "OCR_TEST_FAIL_PAGES", "OCR_TEST_EMPTY", "OCR_TEST_RASTER_DAMAGED_PAGES", "OCR_TEST_UNREADABLE_PAGES"]) delete process.env[k];
      await prisma.job.deleteMany({});
    });
    const upload = async (name: string, content: Buffer) => {
      const { user, actor } = await makeUser();
      const project = await makeProject(user.id);
      const file = await createFile(actor, { projectId: project.id, name, content });
      await prisma.job.deleteMany({});
      await index("FILE", file.id);
      const job = await prisma.job.findFirstOrThrow({ where: { type: "ocr.run", status: "PENDING" } });
      await prisma.job.deleteMany({});
      const view = async () => (await getSourceInsight(actor, "FILE", file.id))!;
      return { actor, file, payload: job.payload as OcrPayload, view, line: async () => ocrLine(await view()) };
    };
    const scan = (count: number) => upload("scan.pdf", Buffer.concat([makePdf(Array.from({ length: count }, () => [])), Buffer.from(`\n% OCR-TEST unlesbar ${++run}\n`)]));
    const tiff = (count: number) => upload("fax.tif", makeTiff(count, `OCR-TEST unlesbar ${++run}`));
    type Upload = Awaited<ReturnType<typeof upload>>;
    /** Knopf und Dienst müssen dasselbe sagen. */
    const expectRetry = async (s: Upload, allowed: boolean) => {
      expect((await s.view()).ocrRetry).toBe(allowed);
      if (!allowed) return expect(retryOcr(s.actor, s.file.id)).rejects.toBeInstanceOf(ValidationError);
      expect(await retryOcr(s.actor, s.file.id)).toBe(true);
      const job = await prisma.job.findFirstOrThrow({ where: { type: "ocr.run" } });
      await prisma.job.deleteMany({});
      return job.payload as OcrPayload;
    };

    it("Zeitlimit von tesseract, keine Seite gelesen: Knopf und neuer Lauf, der die Datei liest", async () => {
      // Zwei Sekunden je Datei begrenzen auch die Seite; der Schein-tesseract bräuchte eine Minute.
      const slow = { ...process.env, OCR_TIMEOUT_SECONDS: "2", OCR_TEST_DELAY_MS: "60000" };
      const photo = await tiff(1);
      expect(await runOcrJob(photo.payload, { env: slow })).toBe("empty");
      expect(await photo.line()).toBe("Texterkennung: kein Text erkannt. Seite 1 ließ sich nicht lesen: Zeitlimit überschritten.");
      await expectRetry(photo, true);

      const s = await tiff(3);
      expect(await runOcrJob(s.payload, { env: slow })).toBe("empty");
      expect(await s.line()).toBe("Texterkennung: kein Text erkannt. Seite 1 ließ sich nicht lesen: Zeitlimit überschritten. Zeitlimit erreicht: 0 von 3 Seiten erkannt.");
      const again = (await expectRetry(s, true))!;
      // Ohne `force` liest die App weiterhin nichts von selbst neu.
      expect(await runOcrJob(s.payload)).toBe("unchanged");
      expect(await runOcrJob(again)).toBe("done");
      expect(await s.line()).toBe("Text per Texterkennung gelesen (3 Seiten, regelbasiert ohne KI).");
      await expectRetry(s, false);
      expect(await runOcrJob(again)).toBe("unchanged");
    });

    it("Fehler oder zerstörte Bilddaten an allen Seiten eines PDFs: ebenso", async () => {
      process.env.OCR_TEST_FAIL = "1";
      const failed = await scan(2);
      expect(await runOcrJob(failed.payload)).toBe("empty");
      await expectRetry(failed, true);
      delete process.env.OCR_TEST_FAIL;
      process.env.OCR_TEST_RASTER_DAMAGED_PAGES = "alle";
      const damaged = await scan(2);
      expect(await runOcrJob(damaged.payload)).toBe("empty");
      await expectRetry(damaged, true);
    });

    it("TIFF mit unlesbaren Bilddaten, auch auf der ersten Seite: Hinweis statt „kein Text“ (Issue #187)", async () => {
      process.env.OCR_TEST_UNREADABLE_PAGES = "1";
      const one = await tiff(1);
      expect(await runOcrJob(one.payload)).toBe("empty");
      expect(await one.line()).toBe("Texterkennung: kein Text erkannt. Seite 1 ließ sich nicht lesen: Die Seite ist vermutlich beschädigt.");
      await expectRetry(one, true);
      const first = await tiff(3);
      expect(await runOcrJob(first.payload)).toBe("partial");
      expect(await first.line()).toBe("Text per Texterkennung gelesen (2 Seiten, regelbasiert ohne KI) — Seite 1 ließ sich nicht lesen: Die Seite ist vermutlich beschädigt.");
      process.env.OCR_TEST_UNREADABLE_PAGES = "1,2,3";
      const all = await tiff(3);
      expect(await runOcrJob(all.payload)).toBe("empty");
      await expectRetry(all, true);
    });

    it("Datei mit Bildendung, aber ohne Bild darin, kommt nie an tesseract (Issue #187)", async () => {
      // Der Schein-tesseract läse sie; das echte Programm nähme sie als Liste von Bildpfaden.
      for (const name of ["liste.tif", "liste.png"]) {
        const s = await upload(name, Buffer.from(`/daten/fremd/OCR-TEST-${++run}\n`));
        expect(await runOcrJob(s.payload)).toBe("empty");
        expect(await s.line()).toBe("Texterkennung: kein Text erkannt. Seite 1 ließ sich nicht lesen: Die Datei ist kein Bild oder beschädigt.");
      }
    });

    it("sauberer Lauf ohne Fund: kein Knopf, auch wenn einzelne Seiten unlesbar waren", async () => {
      process.env.OCR_TEST_EMPTY = "1";
      const s = await scan(2);
      expect(await runOcrJob(s.payload)).toBe("empty");
      expect(await s.line()).toBe("Texterkennung: kein Text erkannt.");
      await expectRetry(s, false);
      expect(await runOcrJob({ ...s.payload, force: true })).toBe("unchanged");

      process.env.OCR_TEST_FAIL_PAGES = "1";
      const mixed = await scan(2);
      expect(await runOcrJob(mixed.payload)).toBe("empty");
      expect(await mixed.line()).toContain("Seite 1 ließ sich nicht lesen");
      await expectRetry(mixed, false);
    });

    it("teilweise gelesen: wie bisher kein Knopf, Seitenzahl und Hinweis unverändert", async () => {
      process.env.OCR_TEST_FAIL_PAGES = "2";
      const s = await scan(3);
      expect(await runOcrJob(s.payload)).toBe("partial");
      expect(await s.line()).toMatch(/^Text per Texterkennung gelesen \(3 Seiten, regelbasiert ohne KI\) — Seite 2 ließ sich nicht lesen: /);
      await expectRetry(s, false);
    });

    it("schon vor dem Update gespeichert: Der Knopf erscheint ohne neuen Lauf", async () => {
      const s = await tiff(1);
      await prisma.fileOcr.create({ data: { fileId: s.file.id, sha256: s.file.sha256, state: "DONE", pages: [], pageCount: 1, pagesDone: 1, message: "Seite 1 ließ sich nicht lesen: Zeitlimit überschritten.", durationMs: 1 } });
      const again = (await expectRetry(s, true))!;
      expect(await runOcrJob(again)).toBe("done");
    });
  });

  describe("Texterkennung nach dem Wiederherstellen (Issue #148)", OCR_TIMEOUT, () => {
    const scanPdf = (mark: string) => Buffer.concat([makePdf([[], []]), Buffer.from(`\n% OCR-TEST ${mark}\n`)]);
    const setup = async () => {
      const { user, actor } = await makeUser();
      const { actor: admin } = await makeUser("ADMIN");
      const project = await makeProject(user.id, ["aktiv", "archiv"]);
      const [active, topic] = project.topics;
      const scan = async (topicId: string | null, name: string) => {
        const f = await createFile(actor, { projectId: project.id, topicId, name, content: scanPdf(`${project.id} ${name}`) });
        await index("FILE", f.id);
        expect((await getSourceInsight(actor, "FILE", f.id))?.facts.scan).toBe(true);
        return f;
      };
      return { actor, admin, project, active, topic, scan };
    };
    type OcrPayload = { fileId: string; sha256: string; pages?: number[] };
    const ocrJobs = async () => (await prisma.job.findMany({ where: { type: "ocr.run", status: "PENDING" }, orderBy: { runAt: "asc" } })).map((j) => ({ ...j, payload: j.payload as OcrPayload }));
    /** Wie der Worker: alle wartenden Bestandsläufe, auch die dabei neu entstehenden. */
    const runBackfills = async (now?: Date) => {
      for (let round = 0; round < 20; round++) {
        const job = await prisma.job.findFirst({ where: { type: "insight.backfill", status: "PENDING" }, orderBy: { createdAt: "asc" } });
        if (!job) return;
        await prisma.job.update({ where: { id: job.id }, data: { status: "DONE", dedupeKey: null } });
        await runInsightBackfill(job.payload as InsightBackfillPayload, now);
      }
      throw new Error("Der Bestandslauf stellt sich endlos neu ein.");
    };

    it("eingeschaltet, während das Topic archiviert war: Wiederherstellen holt die Scans dort nach", async () => {
      process.env.INSIGHT_BACKFILL_SPACING_SECONDS = "30";
      const { actor, admin, active, topic, scan } = await setup();
      await setOcr(admin, false);
      const scans = [await scan(topic.id, "a.pdf"), await scan(topic.id, "b.pdf")];
      const outside = await scan(active.id, "aktiv.pdf");
      await prisma.instanceSetting.create({ data: { key: RULES_VERSION_KEY, value: RULES_VERSION } });
      await prisma.job.deleteMany({});
      await setTopicArchived(actor, topic.id, true);
      await setOcr(admin, true);
      await runBackfills();
      // Der Lauf beim Einschalten lässt das Archiv aus.
      const first = (await ocrJobs()).map((j) => j.payload.fileId);
      expect(first).toContain(outside.id);
      for (const s of scans) expect(first).not.toContain(s.id);

      await prisma.job.deleteMany({});
      await setTopicArchived(actor, topic.id, false);
      const now = new Date();
      await runBackfills(now);
      const queued = await ocrJobs();
      // Nur dieses Topic, je Scan einmal, mit Abstand.
      expect(queued.map((j) => j.payload.fileId).sort()).toEqual(scans.map((s) => s.id).sort());
      expect(queued.map((j) => j.runAt.getTime() - now.getTime())).toEqual([0, 30_000]);
      // Ohne Seitenliste liest der Lauf bis zum Ende des PDFs (zwei Seiten).
      process.env.OCR_TEST_PAGES = "2";
      expect(await runOcrJob(queued[0].payload)).toBe("done");
      delete process.env.OCR_TEST_PAGES;

      // Noch einmal archiviert und zurück: weder Wartendes noch Erkanntes doppelt.
      await prisma.job.update({ where: { id: queued[0].id }, data: { status: "DONE", dedupeKey: null } });
      await setTopicArchived(actor, topic.id, true);
      await setTopicArchived(actor, topic.id, false);
      await runBackfills(now);
      expect((await ocrJobs()).map((j) => j.id)).toEqual([queued[1].id]);
      // Auch ein laufender Auftrag (ohne dedupeKey, wie im Worker) zählt.
      await prisma.job.update({ where: { id: queued[1].id }, data: { status: "RUNNING", dedupeKey: null } });
      await setTopicArchived(actor, topic.id, true);
      await setTopicArchived(actor, topic.id, false);
      await runBackfills(now);
      expect(await ocrJobs()).toEqual([]);
      await prisma.job.deleteMany({});
      delete process.env.INSIGHT_BACKFILL_SPACING_SECONDS;
    });

    it("Projekt: holt nach, aber kein weiter archiviertes Topic; stellt sich hinter Wartendes; ausgeschaltet nichts", async () => {
      process.env.INSIGHT_BACKFILL_SPACING_SECONDS = "30";
      const { actor, admin, project, topic, active, scan } = await setup();
      await setOcr(admin, false);
      const direct = await scan(null, "projekt.pdf");
      const inActive = await scan(active.id, "aktiv.pdf");
      const inArchive = await scan(topic.id, "archiv.pdf");
      await setTopicArchived(actor, topic.id, true);
      await setProjectArchived(actor, project.id, true);
      await prisma.job.deleteMany({});
      const now = new Date();
      await setProjectArchived(actor, project.id, false);
      await runBackfills(now);
      expect(await ocrJobs()).toEqual([]);

      await setProjectArchived(actor, project.id, true);
      await setOcr(admin, true);
      await prisma.job.deleteMany({});
      const waiting = await prisma.job.create({ data: { type: "ocr.run", payload: { fileId: "andere", sha256: "x" }, runAt: new Date(now.getTime() + 60_000) } });
      await setProjectArchived(actor, project.id, false);
      await runBackfills(now);
      const queued = (await ocrJobs()).filter((j) => j.id !== waiting.id);
      expect(queued.map((j) => j.payload.fileId).sort()).toEqual([direct.id, inActive.id].sort());
      expect(queued.map((j) => j.payload.fileId)).not.toContain(inArchive.id);
      expect(queued.map((j) => j.runAt.getTime() - now.getTime())).toEqual([90_000, 120_000]);
      await prisma.job.deleteMany({});
      delete process.env.INSIGHT_BACKFILL_SPACING_SECONDS;
    });

    it("Auswertung veraltet und Scan ohne Erkennung: genau ein Auftrag, aus der Auswertung mit Seitenliste", async () => {
      const { actor, admin, topic, scan } = await setup();
      await setOcr(admin, false);
      const file = await scan(topic.id, "alt.pdf");
      await prisma.sourceInsight.update({ where: { sourceType_sourceId: { sourceType: "FILE", sourceId: file.id } }, data: { rulesVersion: 1 } });
      await setTopicArchived(actor, topic.id, true);
      await setOcr(admin, true);
      await prisma.job.deleteMany({});
      await setTopicArchived(actor, topic.id, false);
      await runBackfills();
      expect(await ocrJobs()).toEqual([]);
      const analyze = await prisma.job.findMany({ where: { type: "insight.analyze", status: "PENDING" } });
      expect(analyze.map((j) => (j.payload as { sourceId: string }).sourceId)).toEqual([file.id]);
      await runInsightAnalyze({ sourceType: "FILE", sourceId: file.id });
      expect((await ocrJobs()).map((j) => [j.payload.fileId, j.payload.pages])).toEqual([[file.id, [1, 2]]]);
      await prisma.job.deleteMany({});
    });

    it("Erkennung war durchgehend an: Ein beim Archivieren wartender Auftrag verfällt und kommt nach dem Wiederherstellen neu", async () => {
      const { actor, topic, scan } = await setup();
      await prisma.job.deleteMany({});
      const file = await scan(topic.id, "wartend.pdf");
      const [job] = await ocrJobs();
      expect(job.payload.fileId).toBe(file.id);
      await setTopicArchived(actor, topic.id, true);
      expect(await runOcrJob(job.payload)).toBe("gone");
      await prisma.job.update({ where: { id: job.id }, data: { status: "DONE", dedupeKey: null } });
      await setTopicArchived(actor, topic.id, false);
      await runBackfills();
      expect((await ocrJobs()).map((j) => j.payload.fileId)).toEqual([file.id]);
      await prisma.job.deleteMany({});
    });

    it("mehr Scans als ein Schub: der Rest folgt am selben Ort; ohne Tesseract stellt sich der Lauf nicht endlos neu ein", async () => {
      const { user, actor } = await makeUser();
      const project = await makeProject(user.id);
      const count = BACKFILL_BATCH + 3;
      const ids = Array.from({ length: count }, (_, i) => `${project.id}-${i}`);
      await prisma.fileEntry.createMany({ data: ids.map((id, i) => ({ id, projectId: project.id, name: `scan-${i}.pdf`, mimeType: "application/pdf", size: 10, sha256: id.padEnd(64, "0").slice(0, 64), createdById: user.id })) });
      await prisma.sourceInsight.createMany({ data: ids.map((sourceId) => ({ sourceType: "FILE" as const, sourceId, rulesVersion: RULES_VERSION, sourceHash: "x", facts: { scan: true }, dates: [], amounts: [], ibans: [] })) });
      const restore = async () => {
        await prisma.job.deleteMany({});
        await setProjectArchived(actor, project.id, true);
        await setProjectArchived(actor, project.id, false);
        await runBackfills();
      };
      try {
        const bin = process.env.TESSERACT_BIN;
        process.env.TESSERACT_BIN = path.join(FAKES, "gibt-es-nicht");
        resetOcrAvailability();
        try {
          await restore();
          expect(await ocrJobs()).toEqual([]);
        } finally {
          process.env.TESSERACT_BIN = bin;
          resetOcrAvailability();
        }
        await restore();
        expect((await ocrJobs()).map((j) => j.payload.fileId).sort()).toEqual([...ids].sort());
      } finally {
        // Dateizeilen ohne Inhalt nicht für andere Tests liegen lassen.
        await prisma.job.deleteMany({});
        await prisma.sourceInsight.deleteMany({ where: { sourceId: { in: ids } } });
        await prisma.fileEntry.deleteMany({ where: { id: { in: ids } } });
      }
    });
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
