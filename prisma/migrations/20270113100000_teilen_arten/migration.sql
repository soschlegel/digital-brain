-- Öffentliche Teilen-Links auch für Dateien, Grafiken und ganze Topics
-- (Issue #158). Nur die neuen Werte: Postgres erlaubt neue Enum-Werte erst
-- nach dem COMMIT zu benutzen, Spalten und Prüfung stehen deshalb in der
-- nächsten Migration.

-- AlterEnum
ALTER TYPE "PublicShareKind" ADD VALUE 'FILE';
ALTER TYPE "PublicShareKind" ADD VALUE 'DIAGRAM';
ALTER TYPE "PublicShareKind" ADD VALUE 'TOPIC';
