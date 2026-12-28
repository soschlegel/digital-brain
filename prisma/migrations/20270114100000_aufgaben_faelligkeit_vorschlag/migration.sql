-- Fälligkeit nur noch aus `@Datum`; unmarkierte Daten werden Vorschläge (Issue #154).
-- Rein ergänzend. Den Bestand stellt der Worker-Job `tasks.backfill` beim Start um
-- (lib/tasks/backfill.ts): Er liest jede Zeile mit ihrem gemerkten Bezug neu.
ALTER TABLE "Task" ADD COLUMN "suggestDate" DATE,
ADD COLUMN "suggestTime" TEXT,
ADD COLUMN "suggestText" TEXT,
ADD COLUMN "suggestDismissed" BOOLEAN NOT NULL DEFAULT false;
