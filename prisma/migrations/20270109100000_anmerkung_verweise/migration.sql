-- Interne Verweise aus Anmerkungen zu Aufgaben für „Verwendet in“
-- (docs/komponenten/verweise.md). Rein ergänzend. Den Bestand füllt der
-- vorhandene Worker-Job content.note-references.backfill (neue
-- Parser-Version), nicht diese Migration.

-- CreateTable
CREATE TABLE "TaskRemarkReference" (
    "remarkId" TEXT NOT NULL,
    "targetType" "NoteReferenceTarget" NOT NULL,
    "targetId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskRemarkReference_pkey" PRIMARY KEY ("remarkId","targetType","targetId")
);

-- CreateIndex
CREATE INDEX "TaskRemarkReference_targetType_targetId_idx" ON "TaskRemarkReference"("targetType", "targetId");

-- AddForeignKey
ALTER TABLE "TaskRemarkReference" ADD CONSTRAINT "TaskRemarkReference_remarkId_fkey" FOREIGN KEY ("remarkId") REFERENCES "TaskRemark"("id") ON DELETE CASCADE ON UPDATE CASCADE;
