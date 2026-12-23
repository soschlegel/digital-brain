-- Eingang: „neu“ und „gesichtet“ unterscheiden (Paket eingangstatus,
-- docs/komponenten/schnelleingang.md, Abschnitt „Eingang durchsehen“).
-- Rein ergänzend: je zwei leere Spalten an Notizen, Links und Dateien.
-- Kein Backfill — was schon im Eingang liegt, gilt als neu; „Alles bisherige
-- als gesichtet markieren“ gibt es in den Einstellungen und per MCP.
-- AlterTable
ALTER TABLE "Note" ADD COLUMN "inboxReviewedAt" TIMESTAMP(3),
ADD COLUMN "inboxReviewedById" TEXT;

-- AlterTable
ALTER TABLE "Bookmark" ADD COLUMN "inboxReviewedAt" TIMESTAMP(3),
ADD COLUMN "inboxReviewedById" TEXT;

-- AlterTable
ALTER TABLE "FileEntry" ADD COLUMN "inboxReviewedAt" TIMESTAMP(3),
ADD COLUMN "inboxReviewedById" TEXT;
