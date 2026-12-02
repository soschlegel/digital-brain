-- Private Projekte: Admins ohne Eigentum/Mitgliedschaft sehen keine Inhalte.
-- Rein ergänzend: neue Spalte mit Standardwert, vorhandene Projekte bleiben
-- nicht privat.
ALTER TABLE "Project" ADD COLUMN "isPrivate" BOOLEAN NOT NULL DEFAULT false;
