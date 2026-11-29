-- Links sammeln (Issue #37): neue Inhaltsart „Links“ (Modell Bookmark) und
-- Quellart BOOKMARK für den Index. Rein ergänzend.
--
-- ALTER TYPE … ADD VALUE: Postgres erlaubt das seit Version 12 auch in einer
-- Transaktion, der neue Wert darf dort nur noch nicht BENUTZT werden. Diese
-- Migration benutzt ihn nicht (kein UPDATE/INSERT mit 'BOOKMARK').
--
-- Die fetch*-/content*-Spalten sind für den späteren Schritt „Ziele
-- auswerten“ vorbereitet und bleiben vorerst leer (docs/komponenten/links.md).
-- CreateEnum
CREATE TYPE "BookmarkFetchState" AS ENUM ('NEVER', 'PENDING', 'FETCHED', 'FAILED', 'BLOCKED');

-- AlterEnum
ALTER TYPE "ChunkSourceType" ADD VALUE 'BOOKMARK';

-- CreateTable
CREATE TABLE "Bookmark" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "topicId" TEXT,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "fetchEnabled" BOOLEAN NOT NULL DEFAULT false,
    "fetchState" "BookmarkFetchState" NOT NULL DEFAULT 'NEVER',
    "fetchedAt" TIMESTAMP(3),
    "fetchError" TEXT,
    "finalUrl" TEXT,
    "contentType" TEXT,
    "contentTitle" TEXT,
    "contentText" TEXT,

    CONSTRAINT "Bookmark_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Bookmark_projectId_topicId_idx" ON "Bookmark"("projectId", "topicId");

-- CreateIndex
CREATE INDEX "Bookmark_updatedAt_idx" ON "Bookmark"("updatedAt");

-- CreateIndex
CREATE INDEX "Bookmark_projectId_url_idx" ON "Bookmark"("projectId", "url");

-- AddForeignKey
ALTER TABLE "Bookmark" ADD CONSTRAINT "Bookmark_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bookmark" ADD CONSTRAINT "Bookmark_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bookmark" ADD CONSTRAINT "Bookmark_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bookmark" ADD CONSTRAINT "Bookmark_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
