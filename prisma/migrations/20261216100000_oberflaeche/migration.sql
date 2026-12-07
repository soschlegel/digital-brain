-- Neue Oberfläche (docs/komponenten/oberflaeche.md): Projektfarbe, angeheftete
-- Projekte, letzter Besuch je Person und Ort. Rein ergänzend: neue Spalte
-- ohne Pflicht (null = Farbe aus der Id), zwei neue Tabellen.

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "color" TEXT;

-- CreateTable
CREATE TABLE "ProjectPin" (
    "userId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectPin_pkey" PRIMARY KEY ("userId","projectId")
);

-- CreateTable
CREATE TABLE "PlaceVisit" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "topicId" TEXT,
    "visitedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlaceVisit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProjectPin_projectId_idx" ON "ProjectPin"("projectId");

-- CreateIndex
CREATE INDEX "PlaceVisit_userId_idx" ON "PlaceVisit"("userId");

-- CreateIndex
CREATE INDEX "PlaceVisit_projectId_idx" ON "PlaceVisit"("projectId");

-- CreateIndex
CREATE INDEX "PlaceVisit_topicId_idx" ON "PlaceVisit"("topicId");

-- AddForeignKey
ALTER TABLE "ProjectPin" ADD CONSTRAINT "ProjectPin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectPin" ADD CONSTRAINT "ProjectPin_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaceVisit" ADD CONSTRAINT "PlaceVisit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaceVisit" ADD CONSTRAINT "PlaceVisit_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaceVisit" ADD CONSTRAINT "PlaceVisit_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Von Hand ergänzt (Prisma kennt Teilindizes nicht und schlägt deshalb kein
-- DROP INDEX vor): höchstens ein Besuch je Person und Ort. Ein Ort ist das
-- Projekt selbst (topicId null) oder ein Topic. Upsert per
-- INSERT … ON CONFLICT mit derselben Bedingung (lib/navigation/visits.ts).
CREATE UNIQUE INDEX "PlaceVisit_userId_projectId_key" ON "PlaceVisit"("userId", "projectId") WHERE "topicId" IS NULL;
CREATE UNIQUE INDEX "PlaceVisit_userId_topicId_key" ON "PlaceVisit"("userId", "topicId") WHERE "topicId" IS NOT NULL;

-- Bestehende Projekte bekommen gleich eine Farbe: reihum durch die Palette
-- in der Reihenfolge des Anlegens (lib/projects/palette.ts, PROJECT_COLORS —
-- dort stehen benachbarte Farben weit auseinander). Neue Projekte erhalten
-- beim Anlegen die seltenste Farbe; NULL bleibt als Rückfall erlaubt.
UPDATE "Project" AS p
SET "color" = (ARRAY['gruen', 'blau', 'orange', 'violett', 'tuerkis', 'pink', 'gelb', 'rot', 'indigo', 'graublau'])[((x.rn - 1) % 10) + 1]
FROM (SELECT "id", row_number() OVER (ORDER BY "createdAt", "id") AS rn FROM "Project") AS x
WHERE p."id" = x."id" AND p."color" IS NULL;
