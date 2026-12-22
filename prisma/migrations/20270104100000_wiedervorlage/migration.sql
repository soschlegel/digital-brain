-- Persönliche Wiedervorlagen „Später wieder zeigen“ (Paket wiedervorlage,
-- docs/komponenten/wiedervorlage.md). Rein ergänzend: eine neue Tabelle,
-- vorhandene Daten bleiben unberührt.
-- CreateTable
CREATE TABLE "Resurface" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sourceType" "ChunkSourceType" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "showFrom" DATE NOT NULL,
    "notify" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Resurface_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Resurface_userId_showFrom_idx" ON "Resurface"("userId", "showFrom");

-- CreateIndex
CREATE INDEX "Resurface_sourceType_sourceId_idx" ON "Resurface"("sourceType", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "Resurface_userId_sourceType_sourceId_key" ON "Resurface"("userId", "sourceType", "sourceId");

-- AddForeignKey
ALTER TABLE "Resurface" ADD CONSTRAINT "Resurface_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
