-- Verknüpfungen von Aufgaben mit Projekten und Topics
-- (lib/tasks/place-links.ts, docs/komponenten/aufgaben.md#verknüpfte-projekte).
-- Rein ergänzend, kein Bestand zu füllen. `taskId` mit SET NULL aus demselben
-- Grund wie bei "TaskRemark": Der Aufgaben-Index wird beim Speichern der Notiz
-- abgeglichen, eine verschwundene Zeile darf die Verknüpfung nicht mitnehmen.

-- CreateTable
CREATE TABLE "TaskPlaceLink" (
    "id" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "taskId" TEXT,
    "taskText" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "topicId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskPlaceLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TaskPlaceLink_noteId_idx" ON "TaskPlaceLink"("noteId");

-- CreateIndex
CREATE INDEX "TaskPlaceLink_taskId_idx" ON "TaskPlaceLink"("taskId");

-- CreateIndex
CREATE INDEX "TaskPlaceLink_projectId_idx" ON "TaskPlaceLink"("projectId");

-- CreateIndex
CREATE INDEX "TaskPlaceLink_topicId_idx" ON "TaskPlaceLink"("topicId");

-- AddForeignKey
ALTER TABLE "TaskPlaceLink" ADD CONSTRAINT "TaskPlaceLink_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "Note"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskPlaceLink" ADD CONSTRAINT "TaskPlaceLink_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskPlaceLink" ADD CONSTRAINT "TaskPlaceLink_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskPlaceLink" ADD CONSTRAINT "TaskPlaceLink_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Von Hand ergänzt (Prisma kennt Teilindizes nicht, wie bei "PlaceVisit"):
-- je Aufgabe höchstens eine Verknüpfung mit demselben Projekt (topicId null)
-- bzw. Topic. Verwaiste (taskId null) sind ausgenommen, NULL gilt als verschieden.
CREATE UNIQUE INDEX "TaskPlaceLink_taskId_projectId_key" ON "TaskPlaceLink"("taskId", "projectId") WHERE "topicId" IS NULL;
CREATE UNIQUE INDEX "TaskPlaceLink_taskId_topicId_key" ON "TaskPlaceLink"("taskId", "topicId") WHERE "topicId" IS NOT NULL;
