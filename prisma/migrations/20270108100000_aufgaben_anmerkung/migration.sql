-- Anmerkungen zu Aufgaben (lib/tasks/remarks.ts,
-- docs/komponenten/aufgaben.md#anmerkungen). Rein ergänzend. `taskId` mit
-- SET NULL: Der Aufgaben-Index wird bei jedem Speichern der Notiz
-- abgeglichen, eine verschwundene Zeile darf die Anmerkung nicht mitnehmen.

-- CreateTable
CREATE TABLE "TaskRemark" (
    "id" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "taskId" TEXT,
    "taskText" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskRemark_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TaskRemark_taskId_key" ON "TaskRemark"("taskId");

-- CreateIndex
CREATE INDEX "TaskRemark_noteId_idx" ON "TaskRemark"("noteId");

-- AddForeignKey
ALTER TABLE "TaskRemark" ADD CONSTRAINT "TaskRemark_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "Note"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskRemark" ADD CONSTRAINT "TaskRemark_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskRemark" ADD CONSTRAINT "TaskRemark_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskRemark" ADD CONSTRAINT "TaskRemark_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
