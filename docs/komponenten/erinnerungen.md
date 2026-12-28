# Erinnerungen für Aufgaben

**Zweck:** An fällige Aufgaben erinnern (Issue #51) — als **Web-Push** der
installierten App bzw. des Browsers und als **Zusammenfassung „Heute“** in
der App. Keine E-Mail (kein Mailserver). Grundlage sind die Aufgaben aus
Notizen ([aufgaben.md](aufgaben.md)).

## Bausteine

| Datei | Aufgabe |
|---|---|
| `lib/reminders/plan.ts` | **rein**: wer, wann, Ruhezeit, Bündelung, Schlüssel, Text der Mitteilung |
| `lib/reminders/tasks.ts` | Aufgaben einer Person laden (über `listTasksWithIndex` wie `listTasks` → `readableWhere`; `createdAt`, `dueRef` und Zuständige aus derselben Abfrage), Orte, an denen sie mitarbeitet (`memberContentRole`) |
| `lib/reminders/run.ts` | ein Lauf: je Person planen, vermerken, senden (Job `reminders.run`) |
| `lib/reminders/settings.ts` | persönliche Einstellungen, stummgeschaltete Orte |
| `lib/reminders/today.ts` | „Heute“ auf der Übersicht, Zähler überfälliger Aufgaben (`navTaskCountsFor`: keine in der ruhigen Startansicht), `dueTasksToday` für die ruhige Startansicht |
| `lib/push/hosts.ts` | erlaubte Push-Dienste (SSRF-Schutz), Test-Ausnahme |
| `lib/push/vapid.ts` | VAPID-Schlüsselpaar der Instanz, Kontakt (`sub`) |
| `lib/push/send.ts` | eine Mitteilung an ein Abo (Verschlüsselung über `web-push`, Versand per `fetch`) |
| `lib/push/subscriptions.ts` | Abos speichern/auflisten/entfernen, Testmitteilung, Zustellung an alle Geräte einer Person |
| `lib/pwa/service-worker.ts` | `push` (Mitteilung zeigen) und `notificationclick` (App an der Stelle öffnen) |
| `app/(app)/einstellungen/erinnerungen/` | Seite und Server Actions |
| `components/reminders/` | Push auf diesem Gerät (`push-device.tsx`), „Heute“ (`today-summary.tsx`), App-Zähler (`app-badge.tsx`) |
| `worker/handlers/reminders.ts` | Handler des Jobs |
| `lib/resurface/notify.ts` | Wiedervorlagen „auch als Mitteilung“ im selben Lauf ([wiedervorlage.md](wiedervorlage.md)) |

## Web Push: Bibliothek für die Kryptografie, eigener Versand

Verschlüsselung der Nutzlast (`aes128gcm`, RFC 8291/8188) und VAPID-Signatur
(RFC 8292, ES256) macht die verbreitete Bibliothek **`web-push`** 4.x
(`generateRequestDetails`; intern `http_ece`, die Referenzumsetzung des
RFC-Autors). Begründung: Kryptografie selbst zu schreiben ist fehleranfällig,
die Bibliothek ist gepflegt (4.0.0 vom November 2026), `npm audit` meldet
nichts, Lizenz MPL-2.0 (Datei-Copyleft, unverändert genutzt). Ihren
**Versand** (`sendNotification` mit `https.request`, Proxy-Unterstützung)
nutzen wir bewusst nicht: `lib/push/send.ts` schickt selbst per `fetch`, damit
die Regeln dieser App gelten — Ziel nur aus der Host-Liste, keine
Weiterleitungen (`redirect: "manual"` → Fehler), Zeitlimit 10 s, keine
Proxy-Variablen, Rumpf der Antwort wird verworfen. TTL 12 Stunden,
`Urgency` normal (Testmitteilung hoch), `Topic` aus dem Tag (gleiche
Mitteilungen ersetzen sich beim Dienst). Nutzlast höchstens 3000 Byte JSON
`{ title, body, url, tag }`.

**VAPID-Schlüssel** (`lib/push/vapid.ts`): keine Variable. Das Paar entsteht
beim ersten Bedarf (Seite „Erinnerungen“ oder erster Versand) und liegt als
InstanceSetting `push.vapid`, der private Schlüssel verschlüsselt
(`sealSecret(…, "push.vapid")`). Gleichzeitiges Anlegen von Server und Worker:
das zuerst gespeicherte gewinnt. Ist es unlesbar (`AUTH_SECRET` geändert),
entsteht ein neues Paar und **alle Abos werden gelöscht** (sie gehören zum
alten Schlüssel; jedes Gerät schaltet Push neu ein — die Seite ersetzt ein Abo
mit fremdem Schlüssel selbst). **Kontakt** (`sub`): Betreiber-E-Mail aus der
Verwaltung (`mailto:`), sonst `PUBLIC_URL`, wenn https (nicht localhost),
sonst `mailto:push@digitalbrain.invalid`.

## Erlaubte Push-Dienste

Die Adresse eines Abos kommt aus dem Browser — ohne Prüfung könnte jede
angemeldete Person den Server POSTs an beliebige Adressen schicken lassen
(SSRF). `checkPushEndpoint`: nur `https`, Standard-Port, keine Zugangsdaten,
höchstens 1000 Zeichen, Host aus dieser Liste (Stand 11/2026, Quellen:
`github.com/pushpad/known-push-services`, Apple-Doku „Sending web push
notifications in web apps and browsers“, Mozilla-Autopush-Doku):

| Host | Browser |
|---|---|
| `fcm.googleapis.com` | Chrome, Edge und Samsung Internet unter Android, Opera (Firebase Cloud Messaging) |
| `push.services.mozilla.com`, `*.push.services.mozilla.com` | Firefox |
| `*.notify.windows.com` | Edge unter Windows (WNS) |
| `*.push.apple.com` | Safari (macOS; iOS/iPadOS ab 16.4 als Home-Bildschirm-App) |

Nicht dabei: `android.googleapis.com` (altes GCM, abgeschaltet). Geprüft
beim Speichern **und** vor jedem Versand; ein unzulässiges Abo wird gelöscht.
Taucht ein neuer Dienst auf, sagt die Seite auch beim zweiten Versuch „Push
ließ sich auf diesem Gerät nicht einschalten“ — dann die Liste ergänzen.

**Test-Ausnahme:** `PUSH_TEST_ORIGIN=http://127.0.0.1:<port>` gibt genau
diesen Ursprung frei, nur mit einer Datenbank `*_e2e`/`*_test`
(`isTestDatabase`, wie `BOOKMARK_FETCH_TEST_ORIGIN`). `scripts/e2e.mjs`
startet dafür `scripts/push-fake.mjs`: ein Schein-Push-Dienst, der die
VAPID-Signatur prüft und die Nutzlast mit dem privaten Schlüssel des Abos
**entschlüsselt** (eigene RFC-8291-Umsetzung — prüft die Bibliothek also
unabhängig).

## Abos (Tabelle `PushSubscription`)

Je Gerät/Browser ein Abo: Adresse (eindeutig), `p256dh`, `auth`, grobe
Gerätebezeichnung (`deviceLabel` aus `lib/drops/device.ts`, nie der volle
User-Agent), angelegt, zuletzt zugestellt, letzter Fehler. Nur über die
Web-Sitzung (keine API-Keys), immer für die angemeldete Person.
Höchstens 20 Geräte je Person (das am längsten nicht zugestellte fällt weg).
Gelöscht werden Abos bei **404/410** vom Push-Dienst, bei unzulässiger
Adresse oder kaputten Schlüsseln, mit **Ausschalten** (Schalter) oder **Entfernen**, beim
**Sperren** der Person (`setUserBlocked`) und beim Löschen des Nutzers
(Cascade). Vorübergehende Fehler (Netz, Zeitlimit, 429, 5xx) werden nur
vermerkt. Audit: `push.subscribe`, `push.unsubscribe` (Ablehnungen nicht).

**Besitzerwechsel nur mit Beweis** (Issue #123): Schaltet im selben Browser
ein anderes Konto Push ein, meldet der Browser sein vorhandenes Abo, und es
gehört danach diesem Konto; das alte bekommt dort nichts mehr. Dafür müssen
außer der Adresse auch **`p256dh` und `auth`** mit den gespeicherten
übereinstimmen (`claimSubscription`, zeitkonstanter Vergleich). Beide
entstehen mit dem Abo im Browser und ändern sich nicht, solange es besteht;
ein neues Abo hat auch eine neue Adresse. Wer nur die Adresse kennt, wird
abgelehnt, und am Abo ändert sich nichts — sonst ließe sich ein fremdes Gerät
stumm schalten. Die Meldung ist dieselbe wie bei einem unbekannten
Push-Dienst (`PUSH_REJECTED_MESSAGE`) und nennt kein anderes Konto. Dass eine
Adresse hier schon angemeldet ist, kann jemand, der sie kennt, trotzdem aus
der Ablehnung schließen (eine freie würde angenommen), aber nicht, bei wem.
Das **eigene** Abo nimmt neue Schlüssel ohne Beweis an: Die Person könnte es
auch entfernen und neu anlegen. Nach einer Ablehnung meldet die Seite das Abo
im Browser ab; der nächste Versuch legt ein neues mit neuer Adresse an, ein
echtes Gerät bleibt also nie ausgesperrt.

**Einschalten im Browser** (`push-device.tsx`): Feature-Erkennung
(`serviceWorker`, `PushManager`, `Notification`); iPhone/iPad außerhalb der
Home-Bildschirm-App → Erklärung statt Schalter; `Notification.permission ===
"denied"` → Erklärung, wie man es freigibt; ohne aktiven Service Worker
(Entwicklungsserver) → Hinweis. Die Berechtigung fragt der Browser **nur
nach dem Umlegen** des Schalters „Push auf diesem Gerät“. „Eingeschaltet“
heißt: der Browser hat ein Abo **und** der Server kennt es. Kein
`pushsubscriptionchange`: Ändert der Browser die Adresse, läuft die alte mit
410 aus und das Gerät verschwindet aus der Liste — dann neu einschalten.

## Wann erinnert wird

Der Worker-Job `reminders.run` läuft alle 5 Minuten (`PERIODIC_TASKS`,
5 Minuten nach dem Ende des letzten Laufs). Je Person mit mindestens einem
Abo (nie Gesperrte) plant `planReminders` rein; Zeiten in Europe/Berlin über
`lib/dates/zone.ts` (Sommer-/Winterzeit, Lücke der Umstellung wie dort).

| Anlass | Schlüssel | Regel |
|---|---|---|
| Aufgabe mit Uhrzeit | `AT_TIME` `<Task>\|<Datum>T<Zeit>` | zur Uhrzeit minus **Vorlauf** (Standard 30 min). Nur zugewiesene. Verpasst bis 60 min nach der Fälligkeit nachgeholt; lag der Zeitpunkt in der Ruhezeit, bis 60 min nach deren Ende. Erst nach der Fälligkeit geschriebene Zeilen erinnern nicht. |
| Zusammenfassung | `SUMMARY` `<Datum>` | zur **Erinnerungszeit** (Standard 08:00; in der Ruhezeit an deren Ende), bis 3 h danach. Enthält heute Fälliges (zugewiesene und, wenn gewünscht, nicht zugewiesene) und **neu** Überfälliges, nennt die Zahl aller überfälligen. Nur wenn es Heutiges oder neu Überfälliges gibt. |
| Aufgabe mit Datum ohne Uhrzeit | `DAY` `<Task>\|<Datum>` | steckt in der Zusammenfassung; kommt sie später am Tag dazu (oder gab es keine), einzeln — nur zugewiesene. |
| Wiedervorlage mit Mitteilung | `RESURFACE` `<Art>:<Id>\|<Datum>` | genau am Tag der Wiedervorlage ab der Erinnerungszeit bis Tagesende, eigene Mitteilung „Wieder da: …“ ([wiedervorlage.md](wiedervorlage.md#mitteilung)); stumm/ausgeblendet/archiviert wie bei Aufgaben |
| überfällig | `OVERDUE` `<Task>\|<Datum>` | einmal, in der ersten Zusammenfassung nach dem Fälligkeitstag. **Danach nicht täglich**: Altes allein löst keine Mitteilung aus (es steht unter „Heute“ und im Zähler). |

- **Wer:** die per `@Name` zugewiesene Person. **Nicht zugewiesene**
  Aufgaben (kein `@` in der Zeile; ein nicht zuordenbares `@Name` zählt als
  zugewiesen): einstellbar je Person, Standard **an**, aber nur für Orte, an
  denen die Person als Eigentümer oder Mitglied mindestens `EDITOR` ist
  (`memberContentRole` in `lib/access` — ein Admin ohne Mitgliedschaft
  arbeitet nicht überall mit) und **nur in der Zusammenfassung**, nie als
  Einzelmitteilung. Begründung: Bei einem Paar mit gemeinsamen Topics sieht
  so jeder morgens, was ansteht, ohne dass jede Zeile zwei Handys klingeln
  lässt.
- **Rechte zum Zeitpunkt des Sendens:** Aufgaben kommen aus `listTasks`
  (`readableWhere`); in einen Ort ohne Leserecht verschoben = keine
  Erinnerung. Erledigte und solche ohne Datum kommen gar nicht an, Kästchen
  aus Notizen, die als Checkliste geführt werden, auch nicht (Filter in
  `listTasks`, [aufgaben.md](aufgaben.md#checklisten)) — ebenso fehlen sie in
  „Heute“ und den Zählern.
- **Nur markierte Fälligkeiten** (`@Datum`, [aufgaben.md](aufgaben.md#fälligkeit)).
  Direkt nach dem Update darauf überspringt `loadReminderTasks` auch Zeilen,
  die `tasks.backfill` noch nicht umgestellt hat (`dueText` ohne `@`).
- **Fälligkeit geändert:** Der Schlüssel enthält die Fälligkeit — die alte
  Erinnerung entfällt, die neue gilt.
- **Ruhezeit** je Person (Standard 22:00–07:00, über Mitternacht; gleiche
  Zeiten = keine): nichts senden; der erste Lauf danach holt das Angefallene
  nach.
- **Bündelung:** Was in EINEM Lauf ansteht, wird EINE Mitteilung
  (Zusammenfassung bzw. „N Erinnerungen“); einzeln nur bei genau einer.
- **Stumm** je Ort („p:<Projekt>“ direkt am Projekt, „t:<Topic>“) für sich
  selbst: keine Mitteilungen, kein Zähler; „Heute“ zeigt weiter.
- **Idempotenz:** `ReminderSent` (eindeutig je Person, Anlass, Schlüssel).
  Vermerkt wird **vor** dem Senden in einer Transaktion; stößt sie auf einen
  vorhandenen Schlüssel (paralleler Lauf), sendet dieser Lauf für die Person
  nichts. Kam die Mitteilung wegen eines vorübergehenden Fehlers auf keinem
  Gerät an, werden die Vermerke zurückgenommen (nächster Lauf). Vermerke
  bleiben 400 Tage.
- **Verspätete Läufe** (Worker beschäftigt, z. B. mit großen PDFs — Issue
  #60 — oder neu gestartet): Die Planung rechnet immer vom tatsächlichen
  „jetzt“ und den Vermerken, nicht vom geplanten Zeitpunkt. Nichts kommt
  doppelt; was liegen blieb, holt der nächste Lauf nach — Erinnerungen mit
  Uhrzeit bis 60 Minuten nach der Fälligkeit, die Zusammenfassung bis 3 Stunden
  nach der Erinnerungszeit, Aufgaben des Tages ohne Uhrzeit den ganzen Tag.
  Fällt auch das aus, erscheint die Aufgabe am nächsten Morgen als neu
  überfällig. Der Lauf rechnet wenig (reine Planung je Person) und wartet
  sonst auf Datenbank und Netz — er hält die Ereignisschleife des Workers
  nicht auf; ein hängender Push-Dienst kostet höchstens 10 s je Gerät.

**Inhalt** (`composeMessage`): Standard Titel der Aufgabe und „heute 15:00
Uhr · Projekt › Topic“ bzw. Zusammenfassung „Aufgaben: 2 heute fällig,
1 überfällig“ mit bis zu 4 Zeilen. Einstellung „Inhalt in der Mitteilung
zeigen“ aus → Titel „Digital Brain“, Text „Du hast fällige Aufgaben.“ (der
Sperrbildschirm zeigt nichts Privates; auch der Push-Dienst sieht den Inhalt
in keinem Fall). Ziel: die Zeile in der Notiz (`…/notizen/<id>#aufgabe-z<n>`)
bzw. `/#heute`.

## Service Worker

`push`: JSON lesen (kaputt → neutrale Mitteilung), `showNotification` mit
Titel, Text, Tag, Icon; Ziel nur als **interner Pfad** (`appPath`: beginnt
mit `/`, nicht `//`, gleiche Herkunft — sonst `/`). `notificationclick`:
schließen, offenes Fenster der App nach vorn holen und dorthin navigieren,
sonst neues Fenster. Caching unverändert; `SW_REVISION` (2) steht im
Quelltext, damit Browser den neuen Worker installieren. **CSP unverändert:**
Die Seite verbindet sich nirgends hin (das Abo legt der Browser selbst bei
seinem Push-Dienst an), Mitteilungen zeigt der Worker (`worker-src 'self'`).

## Einstellungen (Tabelle `ReminderSettings`)

`/einstellungen/erinnerungen` (Reiter **Erinnerungen**): Push auf diesem
Gerät, **Meine Geräte** (Testmitteilung, Entfernen), Erinnerungszeit,
Vorlauf (0, 5, 10, 15, 30, 60, 120 min), Ruhezeit, Inhalt zeigen, nicht
zugewiesene Aufgaben, Zähler am App-Symbol, **Hier nicht erinnern** je Ort
(eingeschaltet = stumm). Ein/Aus steht als
[Schalter](oberflaeche.md#schalter) da und speichert sofort, Zeiten und
Vorlauf speichert das Formular; `setReminderPrefs` nimmt Teilangaben.
Fehlt die Zeile, gelten die Standardwerte. Eingaben mit zod; nur die eigene
Zeile, nur Web-Sitzung.

## In der App

- **„Heute“** (`components/reminders/today-summary.tsx`, Anker `#heute`)
  oben in der Aufgaben-Kachel der Übersicht: Zahl heute fällig und
  überfällig, diese Aufgaben (abhakbar, höchstens 6, der Rest über einen Link
  auf die Seite „Aufgaben“), „Als Nächstes“. Gleiche
  Auswahl wie die Erinnerungen, Stummschaltung ausgenommen. Die Liste darunter
  („Weitere offene Aufgaben“) lässt diese Aufgaben weg.
- **Zähler** am Navigationspunkt „Übersicht“ (oben und in der unteren
  Leiste): überfällige Aufgaben ohne stumme Orte (`overdueCount`, im
  App-Layout; ein Fehler blendet ihn nur aus).
- **App-Zähler** (`navigator.setAppBadge`, nur wo vorhanden): nur wenn
  eingeschaltet, sonst `clearAppBadge`.
- **Ruhige Startansicht** (persönliche Einstellung „Ruhig“,
  [uebersicht.md](uebersicht.md#ruhige-startansicht)): „Heute“ zeigt dort
  höchstens drei Dinge (`dueTasksToday`: dieselbe Auswahl über die schmale
  Abfrage des Zählers, mir zugewiesene vor nicht zugewiesenen, danach
  „Wieder da“), ohne Zahlen und ohne „überfällig“ („seit gestern“). Die
  Zähler der Navigation und der App-Zähler entfallen (`navTaskCountsFor`
  fragt nicht, `appBadge: false` löscht ein altes Abzeichen) — unabhängig
  von „Zähler am App-Symbol“. Mitteilungen (Push) bleiben unverändert.

## Rechte

Lesen der Aufgaben über `lib/access` (`readableWhere`), Mitarbeit an einem
Ort über `memberContentRole`. Abos, Einstellungen und Stummschaltung gehören
nur der Person selbst; API-Keys bekommen `AccessDeniedError`.

## Datenmodell

Migration `20261207100000_erinnerungen` (rein ergänzend, nur neue Tabellen):
`PushSubscription`, `ReminderSettings` (Standardwerte in der Spalte),
`ReminderSent` (`@@unique([userId, kind, key])`). Alle mit Cascade am Nutzer.

## Tests

- `tests/reminders/plan.test.ts`: Vorlauf, verpasst/nachgeholt, nach der
  Fälligkeit geschrieben, Fälligkeit geändert, über Mitternacht, Ruhezeit mit
  Bündelung, Zusammenfassung (heute, neu überfällig, nur einmal, nicht
  täglich, später dazugekommen, Fenster, in der Ruhezeit), Zeitumstellung
  (28.3.2027, 25.10.2026), Auswahl (zugewiesen, nicht zugewiesen, Bearbeiter,
  stumm), Text mit/ohne Inhalt.
- `tests/push/push.test.ts`: Host-Liste, https/Port/Zugangsdaten,
  Test-Ausnahme nur mit Test-Datenbank, Versand an den Schein-Dienst
  (entschlüsselt, VAPID-Signatur, TTL/Urgency/Topic, Umlaute), 410, fremde
  Adresse ohne Anfrage, zu groß, 5xx/429/400, Weiterleitung nicht verfolgt,
  Zeitlimit, kaputte Schlüssel.
- `tests/db/reminders.db.test.ts`: VAPID (einmal, verschlüsselt, ersetzen
  löscht Abos), Kontakt, Abos (Hosts, nur Sitzung, Gerätename, Grenze;
  fremde Adresse mit falschen Schlüsseln, Kontowechsel, eigenes erneut),
  Testmitteilung und 410, Lauf (zur Zeit, einmal, Rechte beim Senden,
  erledigt), nicht zugewiesene nur als Bearbeiter, Admin ohne Mitgliedschaft,
  Inhalt aus, stumm, vorübergehender Fehler nimmt Vermerke zurück, Sperren,
  „Heute“ und Zähler.
- `tests/misc/pwa.test.ts`: `push` und `notificationclick` in einer
  nachgebildeten Worker-Umgebung (nur interne Ziele, kaputte Nutzlast).
- `e2e/erinnerungen.spec.ts`: Einschalten mit erteilter Berechtigung (das
  Abo im Browser ist nachgebildet, Server Action, Versand und Entschlüsselung
  echt), Testmitteilung, Ausschalten, Entfernen, Kontowechsel und fremde
  Adresse, 410, echter Abo-Versuch im
  Headless-Browser (Meldung statt Absturz), Push-Nachricht über CDP an den
  Service Worker → Mitteilung, „Heute“ und Zähler, Einstellungen, stumm,
  Mobilprofil ohne Überlauf.

**Nicht automatisch prüfbar:** ein echtes Abo bei FCM, Mozilla, Apple oder
Microsoft und die Zustellung durch sie, das Aussehen der Mitteilung auf
Android/iOS, Akku-Optimierung von Android, iOS als Home-Bildschirm-App, der
Klick auf eine echte Mitteilung (Logik als Vitest geprüft), der App-Zähler
am Startbildschirm.

## Ausgeblendete und archivierte Projekte

`loadReminderTasks`, „Heute“ (`todayOverview`, `navTaskCounts`) und die
offenen Aufgaben der Übersicht lassen Projekte aus, die die Person
ausgeblendet hat oder die archiviert sind (`quietProjectIds` aus
`lib/navigation/hidden.ts`, `listTasks({ excludeProjectIds })`; in Seiten
`quietProjectIdsOfRender`, je Darstellung einmal geladen). Tests:
`tests/db/archive.db.test.ts`.

Archivierte Topics und einzeln archivierte Notizen (Regel 7a/7b): ihre
Aufgaben lässt schon `listTasks` aus (lib/tasks/service.ts), es braucht
keine eigene Liste. Wiedervorlagen archivierter Einträge bzw. aus
archivierten Topics bleiben in der Liste (`archived`), Mitteilungen dafür
entfallen (`runResurfaceForUser`). Tests: `tests/db/teilarchiv.db.test.ts`.
