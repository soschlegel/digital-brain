-- Transkript eines Links aus vorhandenen YouTube-Untertiteln (Issue #98).
-- Rein ergänzend: neue Tabelle, noch keine Zeilen.
-- CreateEnum
CREATE TYPE "BookmarkTranscriptKind" AS ENUM ('MANUAL', 'AUTO');

-- CreateTable
CREATE TABLE "BookmarkTranscript" (
    "id" TEXT NOT NULL,
    "bookmarkId" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'YOUTUBE',
    "text" TEXT,
    "segments" JSONB,
    "language" TEXT,
    "languageName" TEXT,
    "kind" "BookmarkTranscriptKind",
    "fetchedAt" TIMESTAMP(3),
    "fetchedById" TEXT,
    "tracks" JSONB,
    "errorCode" TEXT,
    "error" TEXT,
    "errorAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookmarkTranscript_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BookmarkTranscript_bookmarkId_key" ON "BookmarkTranscript"("bookmarkId");

-- AddForeignKey
ALTER TABLE "BookmarkTranscript" ADD CONSTRAINT "BookmarkTranscript_bookmarkId_fkey" FOREIGN KEY ("bookmarkId") REFERENCES "Bookmark"("id") ON DELETE CASCADE ON UPDATE CASCADE;
