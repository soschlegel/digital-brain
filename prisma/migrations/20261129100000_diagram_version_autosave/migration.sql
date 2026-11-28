-- Automatisch gespeicherte Excalidraw-Stände zusammenfassen (rein ergänzend).
-- Bestehende Versionen gelten als explizit gespeichert; ihr updatedAt ist ihr createdAt.
ALTER TABLE "DiagramVersion" ADD COLUMN "autosave" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "DiagramVersion" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "DiagramVersion" SET "updatedAt" = "createdAt";
