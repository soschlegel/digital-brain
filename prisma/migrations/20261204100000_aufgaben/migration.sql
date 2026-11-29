-- Aufgaben aus Notizen (rein ergänzend): abgeleiteter Index der Checkbox-Zeilen
-- und Abgleichsstand je Notiz. Der Bestand wird nicht hier, sondern vom Worker
-- nachgezogen (Job tasks.backfill, lib/tasks/backfill.ts).
-- CreateTable
CREATE TABLE "Task" (
    "id" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "line" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "normText" TEXT NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "dueDate" DATE,
    "dueTime" TEXT,
    "dueText" TEXT,
    "dueRef" TIMESTAMP(3),
    "mentions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "assigneeIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NoteTaskState" (
    "noteId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NoteTaskState_pkey" PRIMARY KEY ("noteId")
);

-- CreateIndex
CREATE INDEX "Task_noteId_position_idx" ON "Task"("noteId", "position");

-- CreateIndex
CREATE INDEX "Task_done_dueDate_idx" ON "Task"("done", "dueDate");

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "Note"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NoteTaskState" ADD CONSTRAINT "NoteTaskState_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "Note"("id") ON DELETE CASCADE ON UPDATE CASCADE;

