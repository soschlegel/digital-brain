-- Binärdateien per MCP. Rein ergänzend:
-- 1. ApiKey.fileFromUrl — Key darf Dateien von öffentlichen Adressen laden
--    lassen (Regel 5c). Standard "aus": bestehende Keys gewinnen nichts dazu.
-- 2. UploadTicket — einmalige Upload-Adressen (request_file_upload). Nur der
--    SHA-256 des Tokens wird gespeichert. Ohne Zeile ändert sich nichts.
ALTER TABLE "ApiKey" ADD COLUMN "fileFromUrl" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "UploadTicket" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "apiKeyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT,
    "topicId" TEXT,
    "folder" TEXT NOT NULL DEFAULT '',
    "name" TEXT,
    "fileId" TEXT,
    "baseVersion" INTEGER,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UploadTicket_pkey" PRIMARY KEY ("id"),
    -- Genau ein Ziel: neue Datei (Projekt + Name) ODER neue Version (Datei + Basisversion).
    CONSTRAINT "UploadTicket_target_check" CHECK (
        ("projectId" IS NOT NULL AND "name" IS NOT NULL AND "fileId" IS NULL AND "baseVersion" IS NULL)
        OR ("fileId" IS NOT NULL AND "baseVersion" IS NOT NULL AND "projectId" IS NULL AND "topicId" IS NULL)
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "UploadTicket_tokenHash_key" ON "UploadTicket"("tokenHash");

-- CreateIndex
CREATE INDEX "UploadTicket_apiKeyId_idx" ON "UploadTicket"("apiKeyId");

-- CreateIndex
CREATE INDEX "UploadTicket_userId_idx" ON "UploadTicket"("userId");

-- CreateIndex
CREATE INDEX "UploadTicket_projectId_idx" ON "UploadTicket"("projectId");

-- CreateIndex
CREATE INDEX "UploadTicket_topicId_idx" ON "UploadTicket"("topicId");

-- CreateIndex
CREATE INDEX "UploadTicket_fileId_idx" ON "UploadTicket"("fileId");

-- CreateIndex
CREATE INDEX "UploadTicket_expiresAt_idx" ON "UploadTicket"("expiresAt");

-- AddForeignKey
ALTER TABLE "UploadTicket" ADD CONSTRAINT "UploadTicket_apiKeyId_fkey" FOREIGN KEY ("apiKeyId") REFERENCES "ApiKey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UploadTicket" ADD CONSTRAINT "UploadTicket_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UploadTicket" ADD CONSTRAINT "UploadTicket_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UploadTicket" ADD CONSTRAINT "UploadTicket_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UploadTicket" ADD CONSTRAINT "UploadTicket_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "FileEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
