-- Paket C der neuen Oberfläche (docs/komponenten/oberflaeche.md): Symbol je
-- Projekt, persönliche Einstellungen (Farbschema, Navigation, Reihenfolge der
-- Projekte) und Trigramm-Indizes für die Titelsuche des Schnellwechslers.
-- Rein ergänzend: neue Spalte ohne Pflicht, neue Tabelle, neue Indizes.
-- pg_trgm liegt im Image pgvector/pgvector:pg17 bei und wird wie "vector"
-- (Migration init) vom Datenbank-Benutzer des Stacks angelegt; zudem gilt
-- sie ab PostgreSQL 13 als vertrauenswürdig (Eigentümer der Datenbank genügt).

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "icon" TEXT;

-- CreateTable
CREATE TABLE "UserPreference" (
    "userId" TEXT NOT NULL,
    "theme" TEXT NOT NULL DEFAULT 'system',
    "navHidden" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "navShown" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "projectOrder" TEXT NOT NULL DEFAULT 'alphabetisch',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserPreference_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "Bookmark_title_trgm_idx" ON "Bookmark" USING GIN ("title" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Diagram_title_trgm_idx" ON "Diagram" USING GIN ("title" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "FileEntry_name_trgm_idx" ON "FileEntry" USING GIN ("name" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Note_title_trgm_idx" ON "Note" USING GIN ("title" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Repo_name_trgm_idx" ON "Repo" USING GIN ("name" gin_trgm_ops);

-- AddForeignKey
ALTER TABLE "UserPreference" ADD CONSTRAINT "UserPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
