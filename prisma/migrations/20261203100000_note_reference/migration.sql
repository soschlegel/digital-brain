-- Verweise aus Notizen (Issue #42): interne Links einer Notiz auf Notizen,
-- Dateien, Links (Bookmark) und Grafiken — Grundlage für „Verwendet in“.
-- Rein ergänzend.
--
-- Quelle ist die Notiz (Kaskade beim Löschen). Das Ziel hat bewusst keinen
-- Fremdschlüssel (vier Zieltabellen); verwaiste Zeilen räumt der Aufräumlauf
-- (maintenance.cleanup) ab. Den Bestand füllt NICHT diese Migration, sondern
-- ein idempotenter Worker-Job beim Start (content.note-references.backfill,
-- docs/komponenten/verweise.md) — der Markdown-Parser lebt in TypeScript.
-- CreateEnum
CREATE TYPE "NoteReferenceTarget" AS ENUM ('NOTE', 'FILE', 'BOOKMARK', 'DIAGRAM');

-- CreateTable
CREATE TABLE "NoteReference" (
    "noteId" TEXT NOT NULL,
    "targetType" "NoteReferenceTarget" NOT NULL,
    "targetId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NoteReference_pkey" PRIMARY KEY ("noteId","targetType","targetId")
);

-- CreateIndex
CREATE INDEX "NoteReference_targetType_targetId_idx" ON "NoteReference"("targetType", "targetId");

-- AddForeignKey
ALTER TABLE "NoteReference" ADD CONSTRAINT "NoteReference_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "Note"("id") ON DELETE CASCADE ON UPDATE CASCADE;