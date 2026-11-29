-- Termine aus Notizen (rein ergänzend): Merker, welche erkannten Termine schon
-- eingetragen oder ausgeblendet sind.
-- CreateEnum
CREATE TYPE "CalendarWay" AS ENUM ('LINK', 'ICS', 'GOOGLE', 'DISMISSED');

-- CreateTable
CREATE TABLE "CalendarEntry" (
    "id" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "way" "CalendarWay" NOT NULL,
    "userId" TEXT,
    "title" TEXT NOT NULL,
    "date" TEXT,
    "startTime" TEXT,
    "allDay" BOOLEAN NOT NULL DEFAULT true,
    "eventUrl" TEXT,
    "externalId" TEXT,
    "calendarId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CalendarEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CalendarEntry_noteId_key_key" ON "CalendarEntry"("noteId", "key");

-- AddForeignKey
ALTER TABLE "CalendarEntry" ADD CONSTRAINT "CalendarEntry_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "Note"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarEntry" ADD CONSTRAINT "CalendarEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

