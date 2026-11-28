# Projekte, Topics, Mitglieder, Verwaltung

**Zweck:** Struktur Projekt → Topics und die Verwaltung von Mitgliedern
und Nutzern.

**Seiten** (`app/(app)/…`)
- `/` — Übersicht (Startseite nach der Anmeldung, siehe
  [uebersicht.md](uebersicht.md)).
- `/projekte` — Liste der sichtbaren Projekte, neues Projekt.
- `/projekte/<slug>` — Übersicht (Topics, Topic anlegen, Projekt
  bearbeiten/löschen), Reiter Notizen, Dateien, Grafiken, Repos
  (Platzhalter; Grafiken siehe grafiken.md), Mitglieder (nur Manager). Wer nur Topic-Rechte hat, sieht
  nur die Übersicht mit seinen Topics.
- `/projekte/<slug>/topics/<topic>` — dieselben Inhaltsreiter plus Mitglieder.
- `/einstellungen/api-keys`, `/verwaltung` (nur Admin: einladen, Rolle,
  sperren/entsperren — Sperren beendet alle Sitzungen; der letzte aktive
  Admin kann nicht herabgestuft oder gesperrt werden).

**Dienste:** `lib/projects/service.ts` (Projekte, Topics, Mitglieder) und
`lib/users/service.ts` (Nutzer). Jede Funktion prüft über `lib/access`,
validiert mit zod und schreibt über `lib/audit.ts` ins AuditLog (innerhalb
der Transaktion). Server Actions (`actions.ts` je Bereich) lesen nur das
Formular und rufen die Dienste; Fehler kommen als Meldung zurück
(`lib/action.ts`).

**Regeln:** Kurznamen (`lib/slug.ts`) a–z/0–9/Bindestrich, Projekt
instanzweit, Topic je Projekt eindeutig; leer = aus dem Namen (Umlaute
ausgeschrieben, bei Kollision `-2`, `-3`, …). Löschen kaskadiert auf alle
Inhalte. Projekt-Rollen VIEWER/EDITOR/MANAGER; Topic-Rollen zusätzlich NONE.
Der Eigentümer kann nicht als Mitglied eingetragen werden.

**Tests:** `tests/db/access.db.test.ts`, `e2e/projects.spec.ts`,
`e2e/access.spec.ts`, `e2e/auth.spec.ts` (Einladen/Sperren).
