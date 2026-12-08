-- Transkription von Audio und Video (lib/transcription). Rein ergänzend:
-- Endpunkte haben die Fähigkeit zunächst nicht, Orte transkribieren nicht
-- automatisch, und es gibt noch keine Transkripte.

-- CreateEnum
CREATE TYPE "TranscriptionMode" AS ENUM ('ENDPOINT_ONLY', 'LOCAL_ONLY', 'ENDPOINT_THEN_LOCAL');

-- CreateEnum
CREATE TYPE "TranscriptState" AS ENUM ('QUEUED', 'RUNNING', 'WAITING', 'DONE', 'FAILED', 'CANCELED');

-- CreateEnum
CREATE TYPE "TranscriptOrigin" AS ENUM ('ENDPOINT', 'LOCAL');

-- AlterTable
ALTER TABLE "LlmAssignment" ADD COLUMN     "autoTranscribe" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "transcribe" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "transcriptionMode" "TranscriptionMode" NOT NULL DEFAULT 'ENDPOINT_THEN_LOCAL';

-- AlterTable
ALTER TABLE "LlmEndpoint" ADD COLUMN     "supportsTranscription" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "transcriptionMaxMb" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN     "transcriptionModel" TEXT;

-- CreateTable
CREATE TABLE "Transcript" (
    "id" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "fileVersionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "state" "TranscriptState" NOT NULL,
    "text" TEXT,
    "segments" JSONB,
    "language" TEXT,
    "origin" "TranscriptOrigin",
    "endpointId" TEXT,
    "endpointName" TEXT,
    "model" TEXT,
    "durationSeconds" DOUBLE PRECISION,
    "progress" INTEGER,
    "error" TEXT,
    "requestedById" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Transcript_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Transcript_fileVersionId_key" ON "Transcript"("fileVersionId");

-- CreateIndex
CREATE INDEX "Transcript_fileId_idx" ON "Transcript"("fileId");

-- CreateIndex
CREATE INDEX "Transcript_state_requestedAt_idx" ON "Transcript"("state", "requestedAt");

-- AddForeignKey
ALTER TABLE "Transcript" ADD CONSTRAINT "Transcript_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "FileEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transcript" ADD CONSTRAINT "Transcript_fileVersionId_fkey" FOREIGN KEY ("fileVersionId") REFERENCES "FileVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
