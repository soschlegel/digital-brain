-- Notiz als Checkliste führen (Wunsch einer Anwenderin vom 22.12.2026):
-- Kästchen bleiben in der Notiz abhakbar, erscheinen aber nicht unter
-- „Aufgaben“, „Heute“ und in Erinnerungen. Rein ergänzend: neue Spalte mit
-- Standard false — bestehende Notizen bleiben, wie sie sind (alle Kästchen
-- weiter Aufgaben). Kein Index: gefiltert wird über die Relation Task → Note,
-- deren Zeilen ohnehin über den Primärschlüssel geladen werden.
ALTER TABLE "Note" ADD COLUMN "checklist" BOOLEAN NOT NULL DEFAULT false;
