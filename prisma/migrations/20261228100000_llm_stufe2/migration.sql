-- LLM-Endpunkte Stufe 2 (Issue #57): Termine/Aufgaben vorschlagen, Scans per Bildmodell lesen.
-- Rein ergänzend: neue Spalten mit Standardwert, neue Tabellen. Bestehende Zuweisungen bleiben für die neuen Funktionen aus.

-- CreateEnum
CREATE TYPE "OcrEngine" AS ENUM ('TESSERACT', 'LLM');

-- CreateEnum
CREATE TYPE "LlmSuggestionState" AS ENUM ('TAKEN', 'DISMISSED');

-- AlterTable
ALTER TABLE "FileOcr" ADD COLUMN     "endpointName" TEXT,
ADD COLUMN     "engine" "OcrEngine" NOT NULL DEFAULT 'TESSERACT',
ADD COLUMN     "model" TEXT;

-- AlterTable
ALTER TABLE "LlmAssignment" ADD COLUMN     "readImages" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "suggestions" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "FileVision" (
    "fileId" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "state" "OcrState" NOT NULL,
    "endpointId" TEXT,
    "endpointName" TEXT,
    "model" TEXT,
    "pageCount" INTEGER NOT NULL DEFAULT 0,
    "pagesDone" INTEGER NOT NULL DEFAULT 0,
    "message" TEXT,
    "attemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FileVision_pkey" PRIMARY KEY ("fileId")
);

-- CreateTable
CREATE TABLE "LlmSuggestion" (
    "sourceType" "ChunkSourceType" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "dates" JSONB NOT NULL DEFAULT '[]',
    "tasks" JSONB NOT NULL DEFAULT '[]',
    "reference" TEXT,
    "endpointId" TEXT,
    "endpointName" TEXT,
    "model" TEXT,
    "generatedAt" TIMESTAMP(3),
    "sourceHash" TEXT,
    "attemptHash" TEXT,
    "attemptSourceAt" TIMESTAMP(3),
    "attemptAt" TIMESTAMP(3),
    "attemptError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LlmSuggestion_pkey" PRIMARY KEY ("sourceType","sourceId")
);

-- CreateTable
CREATE TABLE "LlmSuggestionMark" (
    "id" TEXT NOT NULL,
    "sourceType" "ChunkSourceType" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "state" "LlmSuggestionState" NOT NULL,
    "userId" TEXT,
    "noteId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LlmSuggestionMark_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LlmSuggestionMark_sourceType_sourceId_key_key" ON "LlmSuggestionMark"("sourceType", "sourceId", "key");

-- AddForeignKey
ALTER TABLE "FileVision" ADD CONSTRAINT "FileVision_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "FileEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LlmSuggestionMark" ADD CONSTRAINT "LlmSuggestionMark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
