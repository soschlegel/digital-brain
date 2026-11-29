-- Zielseiten gespeicherter Links abrufen (Issue #52). Rein ergänzend: neuer
-- Zustand „nicht unterstützt“, Meta-Beschreibung der Zielseite und ein Index
-- für den Bestandsabruf (alle noch nie abgerufenen Links).
--
-- ALTER TYPE … ADD VALUE ist seit Postgres 12 in einer Transaktion erlaubt,
-- solange der neue Wert dort nicht benutzt wird — diese Migration benutzt
-- ihn nicht. Vorhandene Links behalten ihren Zustand (in der Regel NEVER).

-- AlterEnum
ALTER TYPE "BookmarkFetchState" ADD VALUE 'UNSUPPORTED';

-- AlterTable
ALTER TABLE "Bookmark" ADD COLUMN "contentDescription" TEXT;

-- CreateIndex
CREATE INDEX "Bookmark_fetchState_idx" ON "Bookmark"("fetchState");
