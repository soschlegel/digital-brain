-- Stichworte an Notizen, Links und Dateien (Paket stichworte,
-- docs/komponenten/stichworte.md). Rein ergänzend: neue Tabelle, nichts an
-- vorhandenen Daten. Kein Übernehmen vorhandener „#wort“-Angaben hier —
-- das geschieht beim nächsten Speichern bzw. über den Knopf
-- „Stichworte aus dem Text übernehmen“ (lib/tags/adopt.ts).
-- CreateTable
CREATE TABLE "SourceTag" (
    "sourceType" "ChunkSourceType" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "topicId" TEXT,
    "fromText" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SourceTag_pkey" PRIMARY KEY ("sourceType","sourceId","key")
);

-- CreateIndex
CREATE INDEX "SourceTag_key_idx" ON "SourceTag"("key");

-- CreateIndex
CREATE INDEX "SourceTag_projectId_topicId_idx" ON "SourceTag"("projectId", "topicId");

-- AddForeignKey
ALTER TABLE "SourceTag" ADD CONSTRAINT "SourceTag_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceTag" ADD CONSTRAINT "SourceTag_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

