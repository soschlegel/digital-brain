-- Öffentliche Teilen-Links für Notizen und gespeicherte Links (Issue #96).
-- Rein ergänzend: zwei Enums und eine neue Tabelle, vorhandene Daten bleiben
-- unberührt. Ohne Zeile gibt es keinen öffentlichen Link; die Funktion ist
-- zusätzlich über die InstanceSetting `publicShares.enabled` (Standard aus)
-- geschaltet. Gespeichert wird nur der SHA-256 des Tokens, nie das Token.

-- CreateEnum
CREATE TYPE "PublicShareKind" AS ENUM ('NOTE', 'BOOKMARK');

-- CreateEnum
CREATE TYPE "PublicShareEnd" AS ENUM ('REVOKED', 'MOVED', 'PROJECT_PRIVATE', 'CREATOR_BLOCKED');

-- CreateTable
CREATE TABLE "PublicShare" (
    "id" TEXT NOT NULL,
    "kind" "PublicShareKind" NOT NULL,
    "noteId" TEXT,
    "bookmarkId" TEXT,
    "projectId" TEXT NOT NULL,
    "topicId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "passwordHash" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "endReason" "PublicShareEnd",
    "lastAccessAt" TIMESTAMP(3),
    "accessCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PublicShare_pkey" PRIMARY KEY ("id"),
    -- Genau ein Ziel, passend zur Art.
    CONSTRAINT "PublicShare_target_check" CHECK (
        ("kind" = 'NOTE' AND "noteId" IS NOT NULL AND "bookmarkId" IS NULL)
        OR ("kind" = 'BOOKMARK' AND "bookmarkId" IS NOT NULL AND "noteId" IS NULL)
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "PublicShare_tokenHash_key" ON "PublicShare"("tokenHash");

-- CreateIndex
CREATE INDEX "PublicShare_noteId_idx" ON "PublicShare"("noteId");

-- CreateIndex
CREATE INDEX "PublicShare_bookmarkId_idx" ON "PublicShare"("bookmarkId");

-- CreateIndex
CREATE INDEX "PublicShare_projectId_topicId_idx" ON "PublicShare"("projectId", "topicId");

-- CreateIndex
CREATE INDEX "PublicShare_createdById_idx" ON "PublicShare"("createdById");

-- AddForeignKey
ALTER TABLE "PublicShare" ADD CONSTRAINT "PublicShare_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "Note"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicShare" ADD CONSTRAINT "PublicShare_bookmarkId_fkey" FOREIGN KEY ("bookmarkId") REFERENCES "Bookmark"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicShare" ADD CONSTRAINT "PublicShare_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicShare" ADD CONSTRAINT "PublicShare_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicShare" ADD CONSTRAINT "PublicShare_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
