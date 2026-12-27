-- Eingang: „neu“ und „gesichtet“ auch für Grafiken (Paket eingang,
-- docs/komponenten/schnelleingang.md, Abschnitt „Eingang durchsehen“).
-- Rein ergänzend: dieselben zwei leeren Spalten wie an Notizen, Links und
-- Dateien (20270105100000_eingang_gesichtet).
-- Kein Backfill, dieselbe Regel wie dort — Grafiken, die schon im Eingang
-- liegen, gelten als neu; „Alles bisherige als gesichtet markieren“ gibt es
-- in den Einstellungen und per MCP.
-- AlterTable
ALTER TABLE "Diagram" ADD COLUMN "inboxReviewedAt" TIMESTAMP(3),
ADD COLUMN "inboxReviewedById" TEXT;
