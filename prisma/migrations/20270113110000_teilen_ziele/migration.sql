-- Ziele der neuen Arten (Issue #158): zwei leere Spalten. Ein geteiltes Topic
-- braucht keine — sein Ziel ist der vorhandene Ort ("topicId").
-- Die Prüfung "genau ein Ziel, passend zur Art" wird durch eine weitere
-- ersetzt, die alles bisher Erlaubte weiter erlaubt; vorhandene Zeilen
-- bleiben unberührt.

-- AlterTable
ALTER TABLE "PublicShare" ADD COLUMN "fileId" TEXT,
ADD COLUMN "diagramId" TEXT;

ALTER TABLE "PublicShare" DROP CONSTRAINT "PublicShare_target_check";
ALTER TABLE "PublicShare" ADD CONSTRAINT "PublicShare_target_check" CHECK (
    num_nonnulls("noteId", "bookmarkId", "fileId", "diagramId") = CASE WHEN "kind" = 'TOPIC' THEN 0 ELSE 1 END
    AND CASE "kind"
        WHEN 'NOTE' THEN "noteId" IS NOT NULL
        WHEN 'BOOKMARK' THEN "bookmarkId" IS NOT NULL
        WHEN 'FILE' THEN "fileId" IS NOT NULL
        WHEN 'DIAGRAM' THEN "diagramId" IS NOT NULL
        WHEN 'TOPIC' THEN "topicId" IS NOT NULL
        ELSE false
    END
);

-- CreateIndex
CREATE INDEX "PublicShare_fileId_idx" ON "PublicShare"("fileId");

-- CreateIndex
CREATE INDEX "PublicShare_diagramId_idx" ON "PublicShare"("diagramId");

-- AddForeignKey
ALTER TABLE "PublicShare" ADD CONSTRAINT "PublicShare_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "FileEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicShare" ADD CONSTRAINT "PublicShare_diagramId_fkey" FOREIGN KEY ("diagramId") REFERENCES "Diagram"("id") ON DELETE CASCADE ON UPDATE CASCADE;
