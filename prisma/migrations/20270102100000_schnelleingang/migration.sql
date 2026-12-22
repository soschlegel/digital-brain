-- Schnelleingang (Wunsch einer Anwenderin vom 22.12.2026): ein fester
-- Eingang je Person, in den Schnelleingabe, Teilen und Sprachnotizen ohne
-- Rückfrage schreiben. Rein ergänzend: zwei leere Spalten, leer = kein
-- fester Eingang (Verhalten wie bisher).
--
-- Bewusst OHNE Fremdschlüssel: Ein gelöschtes Topic darf nicht per
-- ON DELETE SET NULL still zum Projekt werden (falscher Ort). Ob der Ort
-- noch existiert, beschreibbar und nicht archiviert ist, prüft die App bei
-- jedem Lesen über lib/access (lib/capture/settings.ts).
ALTER TABLE "UserPreference" ADD COLUMN "captureProjectId" TEXT;
ALTER TABLE "UserPreference" ADD COLUMN "captureTopicId" TEXT;
