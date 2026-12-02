# Verwaltung: Administration und Benutzerverwaltung

**Zweck:** Alles, was nur Admins dürfen, in vier Reitern unter dem
Navigationspunkt **Verwaltung** (Desktop oben, am Handy unter „Mehr“):
Einstellungen der Instanz, die Nutzer samt ihren Rechten in Projekten
und Topics, KI-Endpunkte und private Projekte (ohne Einblick). Am Handy steht unter „Mehr“ zusätzlich **Benutzerverwaltung**
als direkter Eintrag (nur Admins, `app/(app)/layout.tsx`; im Menü gilt nur
der genaueste Eintrag als aktiv).

## Seiten

`app/(app)/verwaltung/…` — Layout mit Reitern (`Tabs`), prüft
`requireAdminPage`; jede Seite prüft zusätzlich selbst.

| Adresse | Reiter | Inhalt |
|---|---|---|
| `/verwaltung` | Administration | MFA-Pflicht, Betreiber (Datenschutz/Nutzungsbedingungen), Adresse des KI-Connectors, Google Kalender |
| `/verwaltung/benutzer` | Benutzerverwaltung | Nutzer einladen; Liste mit Rolle, Status, letzter Anmeldung, MFA, Suche nach Name/E-Mail und Filter nach Status; Rolle ändern, sperren, MFA zurücksetzen |
| `/verwaltung/benutzer/<id>` | Benutzerverwaltung | Detailseite: Konto (dieselben Aktionen) und **Projekte und Topics** |
| `/verwaltung/ki` | KI-Endpunkte | LLM-Endpunkte anlegen, bearbeiten, testen, löschen; Status und Verbrauch ([llm.md](llm.md)) |
| `/verwaltung/private-projekte` | Private Projekte | Private Projekte ohne Einblick: Name, Eigentümer, Anlagedatum; Löschen nach Eintippen des Namens ([projekte-topics.md](projekte-topics.md#private-projekte)) |

Die alte Adresse `/verwaltung` bleibt gültig (jetzt Administration). Wer
kein Admin ist, wird zur Übersicht umgeleitet; eine unbekannte Nutzer-Id
ergibt 404. Kontexthilfe: `verwaltung`, `benutzerverwaltung`,
`zuordnungen` (`lib/help/links.ts`).

**Suche und Filter der Nutzerliste** (`user-list.tsx`, rein clientseitig):
Der Server rendert alle Zeilen (Admins, überschaubare Zahl), die Liste
blendet aus, was nicht passt. Suche: alle Wörter müssen in E-Mail oder
Name vorkommen, ohne Groß/Klein (`lib/users/filter.ts`); dazu Status
(Eingeladen/Aktiv/Gesperrt) und die Zahl „x von y Nutzern“.

## Zuordnungen auf der Detailseite

Alle Projekte der Instanz, eingeklappt (`<details>`), mit Suche nach
Projekt- oder Topicname und dem Filter „Nur Projekte mit Zugriff“. Je
Projekt eine Auswahl **Rolle im Projekt** (Kein Zugriff / Lesen /
Bearbeiten / Verwalten), darunter je Topic **Wie Projekt (geerbt)** oder
eine eigene Rolle, und die **wirksame** Rolle mit Herkunft („Bearbeiten –
vom Projekt geerbt“, „… – eigene Topic-Rolle“, „… – als Eigentümer“,
„… – als Admin“).

- **Speichern je Zeile:** Jede Auswahl hat einen eigenen Knopf, aktiv erst
  nach einer Änderung. Am Handy geht so bei langen Listen nichts verloren,
  und jede Änderung ist für sich im AuditLog. Das Formular sendet selbst
  (kein `<form action>`), weil React Formulare nach einer Form-Action
  zurücksetzt und die gesteuerte Auswahl sonst den alten Wert zeigte.
- **Eigentümer:** keine Auswahl, Hinweis „immer alle Rechte“ (die Dienste
  lehnen den Eigentümer als Mitglied ab).
- **Admin als Ziel:** Hinweis, dass überall `MANAGER` gilt (außer in privaten
  Projekten); Einträge bleiben änderbar und wirken, sobald die Rolle wieder
  `USER` ist (in privaten Projekten sofort).
- **Private Projekte:** erscheinen nur, wenn der HANDELNDE Admin sie selbst
  verwalten darf (Eigentum oder Projekt-Rolle `MANAGER`), und darin nur die
  Topics, die er selbst sieht. Alle anderen fehlen samt Namen, Topics und
  Rollen; hat die angezeigte Person dort Zugang (Eigentum oder sichtbar),
  steht nur ihre Zahl im Hinweis „Dazu kommt 1 privates Projekt …“
  (`data-testid="assignment-private-note"`). Zuweisen scheitert dort
  ohnehin an `requireProjectManager`/`requireTopicManager` (404).
- **Projekt-Rolle entfernen:** Topic-Rollen bleiben bestehen (Regel 4: Name
  des Projekts und diese Topics bleiben sichtbar). Die Oberfläche fragt
  vorher nach und zeigt danach „Keine Projekt-Rolle: … sieht nur …“.
- **Topic-Abweichungen entfernen:** löscht alle Topic-Rollen des Nutzers im
  Projekt; danach gilt überall wieder die Projekt-Rolle. Alles in einer
  Transaktion: Scheitert ein Eintrag, bleibt jede Topic-Rolle bestehen
  (kein Teilzustand). Das AuditLog bleibt je Eintrag (`member.remove` mit
  dem Topic, in derselben Transaktion) — wie beim einzelnen Entfernen,
  damit jede Zeile sagt, welches Topic betroffen war; ein Sammeleintrag
  hätte diese Auskunft verloren.
- Rückweg: Auf den Mitglieder-Seiten von Projekt und Topic sind E-Mail-Adressen
  (auch des Eigentümers) für Admins Links auf die Detailseite.

## Vererbung auf neue Topics

Geprüft, nicht neu gebaut: Regel 2 (`userTopicRole`) nimmt die
Projekt-Rolle, wenn keine Topic-Rolle eingetragen ist; `createTopic` legt
keine `TopicMember`-Zeilen an. Eine Projekt-Rolle gilt damit für jedes
später angelegte Topic. API-Keys: `keyTopicCap` nimmt den Projekt-Scope für
alle Topics. Belegt in `tests/db/user-assignments.db.test.ts` und
`e2e/benutzerverwaltung.spec.ts`.

## Dienste und Rechte

- Lesen: `describeUserAccess(actor, { userId, userRole })` in
  `lib/access/db.ts` bewertet die Rechte eines anderen Nutzers mit denselben
  Regeln (`userProjectRole`, `userTopicRole`, `canSeeProject`) — keine
  zweite Rechte-Logik — und filtert private Projekte nach dem Handelnden
  (`canManageProject`); Ergebnis `{ projects, hiddenPrivateCount }`.
- `setUserTopicRole` mit `INHERIT` ohne vorhandenen Eintrag prüft trotzdem
  `requireTopicManager` — sonst verriete die Antwort, ob es ein Topic gibt.
- `lib/users/assignments.ts`: `getUserAssignments`, `setUserProjectRole`
  (`NONE` = Mitgliedschaft entfernen), `setUserTopicRole` (`INHERIT` =
  Topic-Rolle entfernen), `resetUserTopicOverrides`. Alle nur Admin über
  Web (`canAdministrate`, also nie API-Keys), Eingaben per `zod`.
  Geschrieben wird ausschließlich über `setProjectMember`,
  `removeProjectMember`, `setTopicMember`, `removeTopicMember`
  (`lib/projects/service.ts`), die erneut Projekt- bzw. Topic-Verwaltung
  prüfen und das AuditLog schreiben. Entfernen ohne vorhandenen Eintrag
  schreibt nichts. `removeTopicMember` nimmt optional die Transaktion des
  Aufrufers (`tx`); die Rechteprüfung läuft auch dann dort.
- `lib/users/service.ts`: `getUser` (Detailseite), `listUsers`,
  `inviteUser`, `setUserRole`, `setUserBlocked`; MFA zurücksetzen in
  `lib/auth/mfa.ts`.
- Gesperrte Nutzer: Rollen lassen sich entfernen, aber nicht neu vergeben.

## Tests

`tests/db/user-assignments.db.test.ts` (Rechte: Nutzer, Projekt-Eigentümer
und Admin-API-Key werden abgelehnt; Vererbung auf neue Topics für Nutzer und
Key; Abweichungen setzen/entfernen, alles oder nichts per Test-Trigger;
Entfernen der Projekt-Rolle; Eigentümer/Admin/gesperrt),
`tests/db/private-projects.db.test.ts` (private Projekte nur als Zahl,
Zuweisen scheitert, keine Herkunft „Admin“), `e2e/private-projekte.spec.ts`,
`tests/misc/user-filter.test.ts` (Suche/Status),
`e2e/benutzerverwaltung.spec.ts` (Ablauf auf der Detailseite, Suche und
Filter der Liste, Nicht-Admins, Mobilprofil: direkt über „Mehr“, ohne
Überlauf),
`e2e/auth.spec.ts`, `e2e/mfa.spec.ts` (Einladen, Sperren, MFA
zurücksetzen über die Liste).
