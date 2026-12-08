-- Erstauswertung ohne KI (Issues #60/#61), rein ergänzend: Eckdaten der
-- Zielseite am Link, Erstauswertung je Quelle, Kalender-Merker an Dateien und
-- Links, Ergebnis der Texterkennung je Datei.

-- CreateEnum
CREATE TYPE "OcrState" AS ENUM ('DONE', 'FAILED');

-- AlterTable
ALTER TABLE "Bookmark" ADD COLUMN     "contentMeta" JSONB;

-- CreateTable
CREATE TABLE "SourceInsight" (
    "sourceType" "ChunkSourceType" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "rulesVersion" INTEGER NOT NULL,
    "sourceHash" TEXT,
    "facts" JSONB NOT NULL DEFAULT '{}',
    "dates" JSONB NOT NULL DEFAULT '[]',
    "amounts" JSONB NOT NULL DEFAULT '[]',
    "ibans" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "analyzedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SourceInsight_pkey" PRIMARY KEY ("sourceType","sourceId")
);

-- CreateTable
CREATE TABLE "SourceCalendarEntry" (
    "id" TEXT NOT NULL,
    "sourceType" "ChunkSourceType" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "way" "CalendarWay" NOT NULL,
    "userId" TEXT,
    "title" TEXT NOT NULL,
    "date" TEXT,
    "startTime" TEXT,
    "allDay" BOOLEAN NOT NULL DEFAULT true,
    "eventUrl" TEXT,
    "externalId" TEXT,
    "calendarId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SourceCalendarEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FileOcr" (
    "fileId" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "state" "OcrState" NOT NULL,
    "pages" JSONB NOT NULL DEFAULT '[]',
    "pageCount" INTEGER NOT NULL DEFAULT 0,
    "pagesDone" INTEGER NOT NULL DEFAULT 0,
    "message" TEXT,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FileOcr_pkey" PRIMARY KEY ("fileId")
);

-- CreateIndex
CREATE UNIQUE INDEX "SourceCalendarEntry_sourceType_sourceId_key_key" ON "SourceCalendarEntry"("sourceType", "sourceId", "key");

-- AddForeignKey
ALTER TABLE "SourceCalendarEntry" ADD CONSTRAINT "SourceCalendarEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileOcr" ADD CONSTRAINT "FileOcr_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "FileEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

