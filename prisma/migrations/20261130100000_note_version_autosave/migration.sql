-- Automatisch gespeicherte Notiz-Stände zusammenfassen (rein ergänzend).
-- Bestehende Versionen gelten als explizit gespeichert; ihr updatedAt ist ihr createdAt.
ALTER TABLE "NoteVersion" ADD COLUMN "autosave" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "NoteVersion" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "NoteVersion" SET "updatedAt" = "createdAt";
