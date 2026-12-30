# Rechte (`lib/access`)

**Zweck:** Einzige Stelle, die Rechte entscheidet. Seiten, Actions, MCP,
Git-HTTP, WebSocket und Suche fragen hier.

**Akteur** (`Actor`, `lib/access/types.ts`): Web-Sitzung
(`{ kind: "session", userId, userRole }`), API-Key
(`{ kind: "apiKey", userId, userRole, apiKeyId, scopes }`) oder
Repo-Zugriffstoken (`{ kind: "repoToken", userId, userRole, repoTokenId,
repoId, access, tokenName, tokenPrefix }`, Regel 9). Das Token ist bewusst
eine **eigene Akteur-Art** und kein API-Key mit Sonderform: Jede Regel, die
nicht ausdrücklich nach ihm fragt, behandelt es wie einen Fremden —
`keyProjectCap`/`keyTopicCap` liefern `NONE`, alle „nur Web-Sitzung“-Regeln
lehnen ab, Prüfungen auf `kind === "apiKey"` (Scopes, Schalter, Transfer)
greifen nicht. Eine Sonderform des API-Keys hätte dagegen jede Stelle mit
`kind === "apiKey"` erben lassen (MCP, Upload-Tickets, Werkzeuglisten).

**Regeln** (reine Funktionen, `lib/access/rules.ts`), Rollen
`NONE < VIEWER < EDITOR < MANAGER`:
1. Projekteigentümer: überall `MANAGER`. `ADMIN` ebenso, aber **nur in nicht
   privaten Projekten** (`Project.isPrivate`, Kontextfeld `isPrivate`,
   `isSuperior`). In einem privaten Projekt zählt ein Admin wie jeder
   andere Nutzer: nur Eigentum bzw. eingetragene Projekt-/Topic-Rolle. Weil
   alles über diese Regeln läuft, fallen Seiten, Suche (`readableScope`),
   MCP, Git-HTTP, WebSocket, Export und Übersicht für ihn ohne weitere
   Stelle weg; das Projekt antwortet ihm 404.
2. Topic: Topic-Rolle, falls gesetzt (auch niedriger, auch `NONE`), sonst
   Projekt-Rolle. Damit gilt eine Projekt-Rolle auch in jedem später
   angelegten Topic (Topics anlegen setzt keine Topic-Rollen).
3. Inhalte direkt am Projekt: Projekt-Rolle.
4. Nur Topic-Rechte: Projekt sichtbar (Name), dazu genau diese Topics.
5. API-Key: Minimum aus Nutzerrecht und Scope (`READ`→`VIEWER`,
   `WRITE`→`EDITOR`); Projekt-Scope gilt für alle Topics; ohne Scope kein
   Zugriff. Verwaltung (Mitglieder, Keys, Projekte anlegen/löschen,
   Instanzverwaltung) nur über Web-Sitzung.
   **Enge Ausnahme 5a — Topics anlegen per Key** (`canCreateTopic`,
   `requireTopicCreator`; MCP `create_topic`): nur wenn (a) der Key den
   eigenen Schalter `topicCreate` hat (Standard aus, Migration
   `20261210100000_api_key_topic_create`), (b) der Key am **Projekt** einen
   `WRITE`-Scope hat (Topic-Scopes reichen nicht) und (c) der Nutzer das
   Projekt verwalten darf (MANAGER nach Regel 1 — in privaten Projekten also
   kein Admin ohne Mitgliedschaft). Umbenennen, Löschen, Mitglieder,
   Projekte und Keys bleiben über Keys gesperrt.
   **Enge Ausnahme 5b — in Repos committen per Key** (`canCommitToRepo`,
   `requireRepoCommitter`; MCP `commit_repo_files`): Ein API-Key darf über
   die App in ein Repo committen nur, wenn **alle** gelten: (a) der Key hat
   den eigenen Schalter `repoWrite` (Standard aus, Migration
   `20261226100000_api_key_repo_write`), (b) die wirksame Rolle am Ort des
   Repos ist mindestens `EDITOR` — also `WRITE`-Scope am Ort (Projekt-Scope
   oder Topic-Scope des Repo-Topics) **und** Bearbeitungsrecht des Nutzers,
   (c) das Repo ist `HOSTED` (kein Spiegel), (d) das Projekt ist nicht
   archiviert (Regel 7). Web-Sitzung: wie Push (`EDITOR`, `HOSTED`). Der
   Schalter betrifft nur diesen Weg; `git push` mit dem Key als Passwort
   bleibt wie bisher an Regel 5 gebunden. Das Werkzeug erscheint nur, wenn
   der Schalter an ist und der Key irgendwo wirksam `EDITOR` hat
   (`keyMayCommitToRepos` + `Places.anyWritable`). Fehler: unsichtbar → 404,
   archiviert → `ArchivedProjectError`, Spiegel, fehlender Schalter oder zu
   wenig Recht → 403 mit Grund.
   **Enge Ausnahme 5c — Dateien von Adressen laden per Key**
   (`canLoadFileFromUrl`; MCP `upload_file`/`replace_file` mit `url`): Der
   Server ruft eine Adresse auf, die ein Modell gewählt hat — ein möglicher
   Abflusskanal (Prompt-Injection schreibt gelesene Inhalte in die Adresse).
   Deshalb nur, wenn **alle** gelten: (a) der Instanz-Schalter „Zielseiten
   gespeicherter Links abrufen“ ist an (der Aufrufer reicht ihn als
   `pageFetchEnabled` herein), (b) der Key hat den eigenen Schalter
   `fileFromUrl` (Standard aus, Migration `20261230100000_mcp_binaer`),
   (c) der Key hat irgendwo einen `WRITE`-Scope. Das Recht am Ziel
   entscheidet wie immer Regel 5 im Dienst (`EDITOR`). Web-Sitzungen haben
   diesen Weg nicht. Upload-Tickets (`request_file_upload`) brauchen keinen
   Schalter — dort lädt der Client selbst hoch, der Server ruft nichts auf.
6. Transfer-Ablage (persönlich): Web-Sitzung alles mit den eigenen
   Einträgen; API-Key nach seinem Transfer-Recht (`canUseTransfer`,
   `transferAccessOf`; `requireTransferAccess` in `db.ts`): ablegen ab
   `SEND`, lesen nur `READ_SEND`, verlängern/löschen/übernehmen nie.
7. **Archiviertes Projekt** (`Project.archivedAt`, Kontextfeld `archived`):
   Für **jeden** Akteur — Web-Sitzung, API-Key, Git — ist die wirksame
   Rolle an Inhalten des Projekts und aller seiner Topics höchstens
   `VIEWER`, unabhängig von Eigentum, Admin-Rolle, Mitgliedschaft und Scope
   (`archiveCap` in `effectiveProjectRole`/`effectiveTopicRole`). Lesen,
   Suchen und Exportieren bleiben. Verwaltung (`canManageProject`,
   `canManageTopic`) bleibt bestehen, erlaubt aber nur noch Ansehen
   (Mitglieder, Einstellungen), Wiederherstellen und Löschen
   (`archiveAllows(ctx, action)` mit `ManageAction` = `change` | `view` |
   `lifecycle`). Mitglieder ändern ist gesperrt: Wer umstellen will, stellt
   erst wieder her — so bleibt der eingefrorene Stand samt Zugriffen
   nachvollziehbar. Archivieren und Wiederherstellen (`canArchiveProject`):
   wer das Projekt verwalten darf (Web-Sitzung, `MANAGER` nach Regel 1), in
   privaten Projekten nur der Eigentümer; nie per API-Key. Wer schreiben
   will und den Ort sieht, bekommt `ArchivedProjectError` (403, „Dieses
   Projekt ist archiviert und schreibgeschützt.“, MCP-Code `[ARCHIVED]`).
8. **Öffentliche Teilen-Links** ([teilen-links.md](teilen-links.md)):
   - **Anlegen** (`canSharePublicly`, `requirePublicShareCreator`): nur über
     die Web-Sitzung, Instanz-Schalter an, Projekt nicht archiviert, wirksame
     Rolle am Ort mindestens `EDITOR` — in einem privaten Projekt **nur der
     Eigentümer** (kein Manager, kein Admin). Gilt ebenso für ein **ganzes
     Topic**. Nie per API-Key oder MCP.
   - **Was ein Link zeigt** (`publicShareCovers`, `publicTopicWhere`): den einen
     Inhalt am Ort der Freigabe bzw. alles einzeln nicht Archivierte genau
     dieses Topics; nie Repos. Je Anfrage neu entschieden.
   - **Beim Abruf** (`publicShareCreatorEntitled`, `publicShareStillEntitled`):
     Der Link gilt nur, solange sein Ersteller ihn jetzt noch anlegen dürfte —
     Archivieren ausgenommen (bestehende Links laufen weiter); gesperrt oder
     gelöscht nie. Der öffentliche Abruf selbst hat keinen Akteur und kein
     `readableWhere`; er lädt nur, was `publicShareCovers` erlaubt
     (`lib/shares/public.ts`).
   - **Verwalten** (`canManagePublicShare`, `filterManageablePublicShares`,
     `requirePublicShareManager`): der Ersteller, solange er den Ort lesen
     darf, und wer den Ort verwaltet (`MANAGER`). Nur Web-Sitzung; auch im
     Archiv (Widerrufen verringert, was öffentlich ist).
   - **Sammelprüfungen für Listen** (seit 22.12.2026): `stillEntitledPublicShareIds`
     beantwortet „Ersteller trägt den Link noch“ für viele Links mit
     derselben Entscheidung wie `publicShareStillEntitled` (gemeinsame
     Funktion `creatorStillEntitled`), lädt aber die Ersteller in einer
     Abfrage und den Kontext nur einmal je (Ersteller, Projekt).
     `manageablePublicShares` liefert verwaltbare Links und die Ids mit
     sichtbarer Adresse aus einem Kontext je Projekt (dieselben Regeln wie
     die beiden `filter…`-Helfer).
   - **Adresse wieder anzeigen** (`canSeePublicShareAddress`,
     `filterPublicSharesWithVisibleAddress`; seit 15.12.2026): nur der
     **Ersteller** selbst, nur Web-Sitzung, nur solange er den Link verwalten
     darf. Verwalter und Admins sehen fremde Links ohne Adresse (widerrufen
     können sie trotzdem); API-Keys/MCP nie. Der Dienst gibt die Adresse
     allen anderen gar nicht erst heraus.
9. **Repo-Zugriffstokens** ([git.md](git.md#zugriffstokens)): Akteur
   `repoToken`, nur Git über HTTPS an **einem** Repo.
   - **Wirksam** (`repoTokenRole`, über `gitRepoRole` und
     `requireGitRepoRole`): Minimum aus Token-Recht (`READ`→`VIEWER`,
     `WRITE`→`EDITOR`, Spiegel immer `VIEWER`), der Rolle des Erstellers als
     Person am Ort des Repos (Regeln 1–4 — privat also wie für ihn selbst, ein
     Admin gewinnt nichts) und Regel 7. Jedes andere Repo: `NONE` → 404 wie
     unsichtbar. Bei jedem Aufruf frisch: Rolle entzogen, gesperrt,
     archiviert wirkt sofort.
   - **Überall sonst** `NONE` bzw. abgelehnt: keine Orte (`listVisibleProjects`
     liefert nichts, `readableScope` leer), kein MCP (`actorFromApiKey` kennt
     `dbr_` nicht), keine Ausnahmen 5a–5c, kein Transfer, kein Export, keine
     Verwaltung, kein Commit über die App.
   - **Anlegen** (`canCreateRepoToken`, `requireRepoTokenCreator`): nur
     Web-Sitzung; Lese-Token ab `VIEWER`, Schreib-Token ab `EDITOR` (also nicht
     im Archiv, nicht für Spiegel).
   - **Verwalten** (`canManageRepoToken`, `canManageAllRepoTokens`,
     `repoTokenAccess`, `filterManageableRepoTokens`): eigene Tokens, solange
     man das Repo lesen darf; alle Tokens des Repos, wer den Ort verwaltet
     (`MANAGER`) — Abstufung wie Regel 8. Nur Web-Sitzung, auch im Archiv.
     Gilt gleich für Sehen, Widerrufen, Löschen und „Alle beendeten löschen“
     (das Sammel-Löschen filtert je Token mit derselben Regel).

Festlegungen darüber hinaus:
- Topics anlegen/löschen ist Projektverwaltung (Projekt-`MANAGER`).
  Topic bearbeiten und Topic-Mitglieder verwalten braucht die wirksame
  Topic-Rolle `MANAGER` (ein Projekt-Manager mit Topic-Rolle `NONE` kann das
  Topic also löschen, aber nicht ansehen oder verwalten).
- Projekte anlegen darf jeder angemeldete Nutzer; er wird Eigentümer.
- **Nutzer löschen** (`canDeleteUser`): Admin über Web, nie sich selbst;
  ob die Person noch keine Spuren hat und nicht der letzte aktive Admin
  ist, prüft der Dienst in seiner Transaktion ([benutzerverwaltung.md](benutzerverwaltung.md#nutzer-löschen)).
- Unsichtbares liefert 404 (`NotFoundError`), sichtbar aber zu wenig Recht 403.
- **Unbekannt und unsichtbar sind nicht zu unterscheiden** (Issue #186), weder am
  Status noch am Text. Wer etwas zu einer übergebenen Id lädt und nichts findet,
  wirft `new NotFoundError()` **ohne eigenen Text**; lib/access wirft dieselbe
  Vorgabe. Eigene Texte („Version nicht gefunden.“) erst nach bestandener
  Prüfung. Braucht der fehlende Fall doch eine eigene Meldung, muss der
  unsichtbare sie auch bekommen (`requireWritableNoteOfTask`, `requireMoveTarget`).
  Beim Verschieben im selben Projekt prüft `requireContentRole`, ob das Topic
  dazugehört; keine Vorabprüfung mit eigenem Fehler. `tests/db/not-found.db.test.ts`
  vergleicht beide Fälle je Weg, neue Wege kommen dort in die Tabelle.
  Nicht ausgeglichen: Die Antwortzeit (bei unsichtbar läuft eine Abfrage mehr).
- **Topic löschen** (`requireTopicDeleter`): Verwalter des Projekts, auch bei einem für
  sie verborgenen Topic; sonst 403, wenn das Topic sichtbar ist, und 404, wenn nicht.
- **Privat schalten** (`canSetProjectPrivacy`): nur der Eigentümer über die
  Web-Sitzung, ein und aus — kein Manager, kein Admin, kein API-Key.
- **Private Projekte beaufsichtigen** (`canOverseePrivateProjects`,
  `canDeletePrivateProjectAsAdmin`): Admin über Web darf private Projekte,
  die er nicht ohnehin sieht, nur mit Id, Name, Eigentümer und Anlagedatum
  auflisten und ohne Einblick löschen (Bestätigung durch den Namen im
  Dienst). Ein Eigentümerwechsel oder ein Ändern der E-Mail-Adresse eines
  Nutzers ist in der App nicht vorgesehen; Mitgliedschaften setzen nur
  Projekt-/Topic-Verwalter — so kann sich ein Admin in private Projekte
  nicht hineinschreiben.
- **Grenze:** Der Schutz gilt in der Anwendung, nicht gegen den Betreiber
  des Servers (Datenbank, `DATA_DIR`, Sicherungen) oder eines zugewiesenen
  KI-Endpunkts; es ist keine Verschlüsselung ([sicherheit.md](sicherheit.md)).

**Dateien** (`lib/access/`): Eingang für alle anderen Bereiche ist
`@/lib/access` (`index.ts`); reine Regeln `rules.ts`, Typen `types.ts`. Die
DB-Helfer liegen je Thema in einer Datei:

| Datei | Inhalt |
|---|---|
| `context.ts` | Kontext laden (`loadProjectContext`), gemeinsamer Unterbau; das übrige daraus nur für die Nachbardateien |
| `views.ts` | Rollen, `ProjectView`, sichtbare Projekte und Topics |
| `content.ts` | Rechte an Inhalten und Einträgen, Ziele des Verschiebens |
| `management.ts` | Projekte und Topics verwalten, anlegen, archivieren |
| `read-filter.ts` | Lesefilter für Listen und Suche, Lesbarkeit eines verknüpften Orts (`readablePlaceOfViews`) |
| `members.ts` | Mitglieder eines Ortes, Rechte eines anderen Nutzers |
| `private-projects.ts` | Privat-Schalter, Aufsicht durch Admins |
| `repos.ts` | Commit über die App, Git über HTTPS, Repo-Zugriffstokens |
| `github-backup.ts`, `push-target.ts` | Sicherung nach GitHub, Push-Ziel |
| `public-shares.ts` | öffentliche Teilen-Links |
| `transfer.ts` | Export als ZIP, Transfer-Ablage |

**DB-Helfer:**
- `loadProjectContext(actor, projectId)` — Kontext für die Regeln. Intern
  baut `buildContext` den Kontext aus einer Projektzeile (eine Stelle für
  alle Ladewege), und `loadReadable`/`readableRole` bündeln die Lese-Folge
  „Topic gehört zum Projekt → wirksame Rolle → mindestens `VIEWER`, sonst
  404“, auf der `requireContentRole`, `readableWhereAtPlaces`,
  `requireRepoCommitter`, `requireGithubBackupView`, `requirePushTargetView`,
  `publicShareAccess` und `repoTokenAccess` aufsetzen. Die Archiv-Regel
  prüft jede dieser Funktionen danach selbst.
- `getProjectRole(actor, projectId)`, `getTopicRole(actor, topicId)` → `MemberRole`.
- `listVisibleProjects(actor)` → `ProjectView[]` (Projekt, sichtbare Topics,
  Rollen, `canManage`).
- `requireProjectView(actor, projectId)`, `requireProjectViewBySlug(actor, slug)`,
  `requireTopicView(actor, projectId, topicSlug)`.
- `requireContentRole(actor, { projectId, topicId? }, min, { changes? })` —
  für Inhalte. Im archivierten Projekt wirft jede Anforderung über `VIEWER`
  (und mit `changes: true` auch eine, die sonst Leserecht genügen ließe,
  z. B. Termin in den eigenen Kalender eintragen) `ArchivedProjectError`.
- `requireProjectManager(actor, projectId, action = "change")`,
  `requireTopicManager(actor, topicId, action = "change")` — `view`
  (Mitgliederliste, KI-Einstellungen ansehen) und `lifecycle` (Projekt
  löschen) gehen auch im Archiv.
- `requireProjectArchiver(actor, projectId)` — Archivieren/Wiederherstellen.
- `ProjectView` trägt `archived`, `canManage` (Einstellungsseiten sichtbar),
  `canChange` (verwalten **und** ändern; im Archiv `false`) und `canArchive`.
- `requireMoveTarget(actor, { projectId, topicId })` — Ziel eines
  Verschiebens in ein anderes Projekt: `EDITOR` wie beim Anlegen; jeder
  Fehlschlag (unbekannt, unsichtbar, nur lesbar) → `NotFoundError`, damit
  eine Id nichts über fremde Orte verrät. `listWritablePlaces(actor)` —
  alle Orte mit `EDITOR` (Auswahl „Verschieben“), nach denselben Regeln
  inkl. privater Projekte und Key-Scopes. Verschieben verlangt `EDITOR` am
  Ursprung (wie Löschen) **und** am Ziel ([projekte-topics.md](projekte-topics.md#verschieben)).
  Das Sammel-Verschieben prüft das Ziel einmal vorab mit
  `requireMoveTarget` (auch innerhalb des Projekts) und jeden Eintrag mit
  den `plan*Move`-Funktionen der Dienste — keine eigene Rechte-Logik
  ([projekte-topics.md](projekte-topics.md#mehrere-auf-einmal)).
- `describeUserAccess(viewer, { userId, userRole })` — Rechte EINES anderen
  Nutzers in allen Projekten (eingetragene und wirksame Rolle samt Herkunft)
  für die Benutzerverwaltung; bewertet mit denselben Regeln, Aufruf nur nach
  Admin-Prüfung im Dienst ([benutzerverwaltung.md](benutzerverwaltung.md)).
  Private Projekte nur, wenn der Handelnde (`viewer`) sie selbst verwalten
  darf (darin nur seine sichtbaren Topics); sonst nur als Zahl
  (`hiddenPrivateCount`). Herkunft „admin“ nie in privaten Projekten.
- `requireProjectPrivacyOwner(actor, projectId)` — Privat-Schalter.
- `listHiddenPrivateProjects(actor)` — private Projekte, die der Admin nicht
  sieht: nur `id`, `name`, `owner` (Name, E-Mail), `createdAt`.
- `requirePrivateProjectAdminDelete(actor, projectId)` — Admin-Löschung;
  nicht private oder unbekannte Projekte → 404.
- `requireExportAccess(actor)` (Regel `canExportContent`) — Export als ZIP
  nur über die Web-Sitzung, nie mit API-Key ([export.md](export.md)).
- Sicherung nach GitHub ([github-sicherung.md](github-sicherung.md)):
  Regeln `canConfigureGithubBackup` (nur Web-Sitzung, `MANAGER` am Ort, in
  privaten Projekten nur der Eigentümer) und `canRunGithubBackup` (ab
  `EDITOR`); Helfer `requireGithubBackupView` (ab `VIEWER`, liefert, was der
  Akteur darf), `requireGithubBackupConfig`, `requireGithubBackupRun` und
  `githubBackupRunActor` — der Worker handelt mit den Rechten der
  einrichtenden Person **zum Zeitpunkt des Laufs**; gesperrt, gelöscht oder
  ohne Verwaltungsrecht → Abbruch.
- Push-Ziel eigener Repos ([git.md](git.md#push-ziel)): Regeln
  `canConfigurePushTarget` (Einrichten, Ändern, Entfernen, **Brain-Stand
  erzwingen** — wie die Sicherung nach GitHub: nur Web-Sitzung, `MANAGER` am
  Ort des Repos, in privaten Projekten nur der Eigentümer; nur HOSTED, nicht
  im Archiv), `canRunPushTarget` („Jetzt übertragen“, ab `EDITOR`) und
  `canPullFromPushTarget` („Stand vom Ziel holen“, `EDITOR`, nur
  Web-Sitzung). Begründung: Anders als ein Spiegel (holt herein, `EDITOR`)
  schickt das Ziel den Verlauf hinaus, und Erzwingen überschreibt fremde
  Commits — das entscheidet, wer den Ort verwaltet. Holen braucht nur
  Schreibrecht, weil es nichts überschreibt (Fast-Forward oder eigener Branch
  `ziel/<branch>`), das Ziel ein Verwalter festgelegt hat und ein Bearbeiter
  denselben Stand ohnehin pushen könnte; über API-Keys nicht. Helfer
  `requirePushTargetView` (ab `VIEWER`, liefert, was der Akteur darf),
  `requirePushTargetConfig`, `requirePushTargetRun`, `requirePushTargetPull`
  und `pushTargetRunActor` — der Worker überträgt nur, solange die
  einrichtende Person das Ziel noch verwalten darf.
- `readableScope(actor, { projectId? })` (Listen für Raw-SQL) und
  `readableWhere(actor, { projectId? })` (Prisma-Bedingung für Modelle mit
  `projectId`/`topicId`) — Lesefilter für Listen und Suche.
- `readableWhereAtPlaces(actor, projectId, topicIds)` — Lesefilter für
  bestimmte Orte EINES Projekts (`null` = direkt am Projekt), z. B. die
  MCP-Listen über Projekt und Topics in einer Abfrage. Prüft jeden Ort wie
  `requireContentRole(…, "VIEWER")` (sonst `NotFoundError`), aber mit einem
  Kontext statt einem je Ort.

## Was darf welche Rolle?

Wirksame Rolle am Ort (Projekt ohne Topic bzw. Topic). Die Spalte „Admin“
gilt nur für nicht private Projekte; in privaten hat ein Admin die Rechte
seiner eingetragenen Rolle (oder keine).

| Aktion | `VIEWER` | `EDITOR` | `MANAGER` | Admin |
|---|---|---|---|---|
| Inhalte sehen, suchen, herunterladen, Git clone/fetch | ja | ja | ja | ja |
| Projekt/Topic als ZIP exportieren (nur Lesbares, nur Web-Sitzung) | ja | ja | ja | ja |
| Notizen, Aufgaben (abhaken), Links, Dateien, Grafiken anlegen, ändern, verschieben, löschen | — | ja | ja | ja |
| Inhalt in ein anderes Projekt verschieben (Bearbeiten am alten **und** am neuen Ort) | — | ja | ja | ja |
| Repos anlegen, pushen | — | ja | ja | ja |
| Push-Ziel eines Repos: Stand sehen / „Jetzt übertragen“, „Stand vom Ziel holen“ (holen nur Web) | ja / — | ja / ja | ja / ja | ja / ja |
| Push-Ziel einrichten, ändern, entfernen, Brain-Stand erzwingen (nur Web-Sitzung; privat: nur Eigentümer) | — | — | ja | ja |
| Per KI-Assistent in ein eigenes Repo committen (nur Key mit Schalter „Darf in Repos schreiben“, Regel 5b) | — | ja | ja | ja |
| Per KI-Assistent eine Datei von einer Adresse laden lassen (nur Key mit Schalter „Darf Dateien von Adressen laden“ und eingeschaltetem Abruf, Regel 5c) | — | ja | ja | ja |
| Sicherung nach GitHub: Stand sehen / „Jetzt sichern“ | ja / — | ja / ja | ja / ja | ja / ja |
| Mitglieder des Ortes verwalten | — | — | ja | ja |
| Sicherung nach GitHub einrichten, ändern, entfernen (nur Web-Sitzung; privat: nur Eigentümer) | — | — | ja | ja |
| KI-Auswertung des Ortes einstellen (allgemein wählbare Endpunkte; [llm.md](llm.md)) | — | — | ja | ja (jeder eingeschaltete Endpunkt) |
| Automatische Kurzfassung löschen / neu erzeugen | — | ja | ja | ja |
| Audio/Video transkribieren, abbrechen, „Als Notiz übernehmen“ ([transkription.md](transkription.md)); Transkript lesen ab VIEWER | — | ja | ja | ja |
| Transkription auf dem Server, Whisper-Modelle laden/löschen | — | — | — | ja |
| Topic bearbeiten | — | — | ja (Topic-Rolle) | ja |
| Topics anlegen/löschen, Projekt bearbeiten/löschen | — | — | ja (Projekt-Rolle) | ja |
| Nutzer einladen, sperren, MFA-Pflicht, Instanz-Einstellungen, Rechte je Nutzer (Benutzerverwaltung), KI-Endpunkte | — | — | — | ja |
| Notiz, Link, Datei, Grafik, ganzes Topic öffentlich teilen (Schalter an, nur Web; privat: nur Eigentümer; nicht im Archiv) | — | ja | ja | ja |
| Öffentliche Links eines Orts ansehen und widerrufen (eigene immer) | — | eigene | ja | ja |
| Zugriffstoken für ein Repo anlegen (nur Web): Lesen / Schreiben | ja / — | ja / ja | ja / ja | ja / ja |
| Zugriffstokens eines Repos ansehen und widerrufen (eigene immer, nie Klartext) | eigene | eigene | ja | ja |
| Projekt privat schalten / wieder öffnen | — | — | nur Eigentümer | — |
| Privates Projekt ohne Einblick sehen (Name, Eigentümer, Datum) und löschen | — | — | — | ja (auch privat) |

Über einen API-Key gilt höchstens `READ` → `VIEWER` bzw. `WRITE` →
`EDITOR`, und nie die Zeilen ab „Mitglieder“. „Jetzt sichern“ geht per
MCP (`backup_to_github`) mit wirksamem `EDITOR`.

## Nicht freigegebene Verknüpfungen von Aufgaben

Sonst gilt überall: Was jemand nicht lesen darf, wird nicht erwähnt. **Eine
Ausnahme**, bewusst vom Eigentümer entschieden (27.12.2026): Wer eine Aufgabe
sieht, erfährt, dass sie mit einem Projekt oder Topic
[verknüpft](aufgaben.md#verknüpfte-projekte) ist, das er nicht lesen darf —
als „nicht freigegeben“ (MCP: „not shared“).

- Heraus geht nur die **Zahl** (`notShared` in `lib/tasks/place-links.ts`), nie
  Name, Farbe, Symbol, Adresse oder Id. Das gilt auch für Admins bei fremden
  privaten Projekten und für API-Keys außerhalb ihrer Scopes.
- Maßstab ist `readablePlaceOfViews` (`lib/access/read-filter.ts`), derselbe wie
  `requireContentRole(…, "VIEWER")`.
- Setzen, Lösen und Löschen brauchen Leserecht am Ziel; ein unlesbares Ziel
  antwortet wie ein unbekanntes.
- Nur an dieser Stelle: an der Aufgabe und bei ihren verwaisten Verknüpfungen
  in der Notiz. In der Gegenrichtung (Rückverweis am Projekt), bei Verweisen in
  Notizen und bei „Verwendet in“ fehlt Unlesbares weiter ohne Hinweis.
- Das Echtzeit-Ereignis fürs Ziel (`task.linked`) geht nur an Verbindungen mit
  Leserecht an **beiden** Orten, sonst verriete schon sein Eintreffen etwas
  ([server-worker-ereignisse.md](server-worker-ereignisse.md#echtzeitkanal-librealtimehubts-apiws)).

## Archivierte Projekte (Regel 7)

Jeder Schreibweg und woher die Sperre kommt. „Zentral“ heißt: Die
Entscheidung fällt in `lib/access` (`archiveCap` über die wirksame Rolle,
`requireContentRole`, `requireProjectManager`/`requireTopicManager`,
`canCreateTopic`, `canConfigureGithubBackup`, `canSetProjectPrivacy`) — der
Dienst ruft nur seine bisherige Prüfung auf. Geprüft in
`tests/db/archive.db.test.ts` je Weg als Verwalter über Web **und** mit
API-Key (`WRITE`).

| Schreibweg | Dienst / Eingang | Sperre |
|---|---|---|
| Notiz anlegen, speichern, Version wiederherstellen, löschen | `lib/content/notes.ts` (Web, MCP `create_note`, `update_note`) | zentral (`requireContentRole … EDITOR`) |
| Aufgabe abhaken, Aufgabe anlegen | `lib/tasks/service.ts` (Web, MCP `set_task_done`, `create_task`) | zentral |
| Anmerkung einer Aufgabe speichern, zuordnen, löschen | `lib/tasks/remarks.ts` (Web, MCP `set_task_remark`) | zentral |
| Aufgabe mit Projekt/Topic verknüpfen, lösen, verwaiste zuordnen/löschen | `lib/tasks/place-links.ts` (Web, MCP `set_task_link`) | zentral, am Ort der Aufgabe; das verknüpfte Ziel darf archiviert sein (es ändert sich nicht) |
| Datei hochladen, ersetzen, umbenennen, löschen | `lib/content/files.ts`, `PUT /api/files` (MCP `upload_file`, `replace_file`) | zentral |
| Link anlegen, ändern, löschen, neu abrufen | `lib/bookmarks/service.ts`, `fetch.ts` (MCP `create_link`, `update_link`, `refetch_link`) | zentral |
| Grafik anlegen, speichern, umbenennen, Vorschau, löschen | `lib/diagrams/service.ts` (MCP `create_diagram`, `update_diagram`) | zentral |
| Repo anlegen, ändern, löschen, ZIP-Import, Spiegel einrichten/„Jetzt abholen“ | `lib/git/service.ts` | zentral (`requireRepo … EDITOR`) |
| Commit per MCP (`commit_repo_files`) | `lib/git/service.ts` `commitRepoFiles` | zentral (`requireRepoCommitter` → `canCommitToRepo` → `ArchivedProjectError`) |
| Push-Ziel einrichten/ändern/entfernen, übertragen, Stand holen, erzwingen | `lib/git/push-mirror-service.ts` | zentral (`requirePushTarget…` → `ArchivedProjectError`); eingereihte Läufe überspringen im Worker, `requestPushMirror` plant nicht |
| Git-Push über HTTP | `lib/git/http.ts` | zentral; eigene Meldung im git-Client (`ArchivedProjectError` → `denyPush`) |
| Verschieben heraus und hinein (alle Arten, MCP `move_item`) | `lib/content/move.ts` `requireMoveTarget`, Dienste | zentral (Ursprung und Ziel `EDITOR`); MCP prüft das Ziel vorab über `Places.archived` für den eindeutigen Code |
| Mehrere auf einmal verschieben (Auswahlmodus, MCP `move_items`) | `lib/content/move-many.ts` → `plan*Move` der Dienste und `requireMoveTarget` | zentral, dieselben Prüfungen wie einzeln (keine eigene Logik); Ziel einmal vorab, jeder Eintrag einzeln; Titel abgelehnter Einträge nur über `readableWhere` |
| Schnellnotiz, Teilen-Ziel, Übernahme aus Posteingang und Transfer | `createNote`/`createFile`/`createBookmark`, `importMail`, `importDrop` | zentral; Ziele fehlen ohnehin (`listWritablePlaces`) |
| Termin eintragen (Link, .ics, Google), „Kein Termin“ | `lib/calendar/entries.ts`, `google/service.ts` | eigene Angabe nötig: Eintragen braucht sonst nur Leserecht, ändert aber die Notiz-Merker → `requireContentRole(…, "VIEWER", { changes: true })` |
| KI-Kurzfassung löschen/neu erzeugen | `lib/llm/summary.ts` | zentral |
| Transkription anstoßen, abbrechen, als Notiz übernehmen (MCP `transcribe_file`) | `lib/transcription/service.ts` | zentral (`requireContentRole … EDITOR`); eingereihte Aufträge enden im Job (`isProjectArchived`), die Automatik greift nicht |
| KI-Zuweisung ändern | `lib/llm/placement.ts` `setPlaceLlm` | zentral (`requireProjectManager`/`requireTopicManager`, `change`) |
| Sicherung nach GitHub einrichten/entfernen/auslösen (MCP `backup_to_github`) | `lib/github-backup/service.ts` | zentral (`canConfigureGithubBackup`, wirksame Rolle; `requireGithubBackup…` meldet `ArchivedProjectError`) |
| Topic anlegen (Web, MCP `create_topic`), ändern, löschen | `lib/projects/service.ts` | zentral (`canCreateTopic`, `requireTopicManager`, `requireProjectManager`) |
| Projekt bearbeiten, Privat schalten, Mitglieder setzen/entfernen (auch Benutzerverwaltung) | `lib/projects/service.ts`, `lib/users/assignments.ts` | zentral (`change`) |
| Öffentlichen Link anlegen | `lib/shares/service.ts` | zentral (`canSharePublicly` → `ArchivedProjectError`); bestehende Links laufen weiter, Widerrufen bleibt erlaubt |

Erlaubt bleiben: lesen, suchen, exportieren (ZIP), Git clone/fetch,
anheften, ausblenden, Besuch merken; für Verwalter Mitglieder und
Einstellungen ansehen, wiederherstellen, löschen (`deleteProject` mit
`lifecycle`). Lese-Werkzeuge per MCP (auch `get_abap_*`) bleiben erlaubt.

## Archivierte Topics, Notizen und Links (Regel 7a/7b)

Rein ergänzend zu Regel 7, gleiche Mechanik (Migration
`20270107100000_teilarchiv`, Felder `archivedAt`/`archivedById` an Topic,
Note, Bookmark).

- **7a Topic:** Kontextfeld `archivedTopicIds`; ob ein Ort archiviert ist,
  beantwortet ausschließlich `placeArchived(ctx, topicId)` (Projekt **oder**
  Topic). `archiveCap(ctx, topicId)` deckelt `effectiveTopicRole` auf
  `VIEWER`; damit greifen alle Wege, die über die wirksame Rolle gehen
  (Dienste, MCP, Git-Push, Repo-Tokens, `listWritablePlaces`). Regeln mit
  eigener Archiv-Abfrage fragen `placeArchived` mit dem Topic des Orts:
  `canCommitToRepo`, `canSharePublicly`, `canConfigureGithubBackup`,
  `canConfigurePushTarget`, `canRunPushTarget`, `archiveAllows(ctx, action,
  topicId)` (Topic-Verwaltung: nur ansehen, wiederherstellen; Löschen ist
  Projektverwaltung und bleibt). Archivieren/wiederherstellen:
  `canArchiveTopic` = `canManageTopic` (nur Web) und Projekt nicht archiviert.
  Fehler: `ArchivedTopicError` („Dieses Topic ist archiviert und
  schreibgeschützt.“) — Unterklasse von `ArchivedProjectError`, damit MCP
  (`[ARCHIVED]`, eigener Text je `scope`), Git (`denyPush`) und
  Sammelaktionen ohne Änderung mitziehen. Ist das Projekt archiviert, meldet
  `archivedPlaceError` immer das Projekt (Vorrang).
- **7b Notiz/Link:** `entryArchiveBlocks(entry, min, opts)`; in der
  Datenbank-Schicht `requireEntryRole(actor, { projectId, topicId,
  archivedAt }, min, opts)` — erst der Ort wie `requireContentRole`, dann
  `ArchivedEntryError` für alles über Lesen bzw. mit `changes`.
  `archivedAt` ist Pflichtfeld des Ziels, damit kein Aufrufer es vergisst.
  Archivieren/wiederherstellen: `canArchiveEntry` (wirksam `EDITOR`, Web
  oder Key mit `WRITE`; nicht in archiviertem Projekt/Topic) über
  `requireEntryArchiver`.
- **Persönliches bleibt erlaubt:** Wiedervorlage setzen (Leserecht ohne
  `changes`), anheften, Besuch merken. Termin eintragen ist wie im Projekt
  gesperrt (`changes`).
- **Öffentliche Links:** wie Regel 7 — bestehende laufen weiter
  (`publicShareCreatorEntitled` sieht weder Projekt- noch Topic-Archiv),
  neue sind weder im archivierten Topic noch für archivierte Einträge
  anlegbar (`requirePublicShareCreator` mit `EntryTarget`), Widerrufen geht.

| Schreibweg | Topic archiviert | Eintrag archiviert |
|---|---|---|
| Notiz anlegen/speichern/löschen/Version wiederherstellen, Checkliste, Abhaken, „+ Eintrag“, Aufgabe anlegen | zentral (`requireContentRole` → `placeArchived`) | `requireNote` → `requireEntryRole`; `saveNote`/`updateBookmark` prüfen zusätzlich in der gesperrten Transaktion |
| Anmerkung und Verknüpfungen einer Aufgabe | zentral | `requireEntryRole`, erneut in der gesperrten Transaktion |
| Link ändern/löschen/verschieben/neu abrufen, Transkript holen | zentral | `requireBookmark`, `refetchBookmark`, `fetchBookmarkTranscript` → `requireEntryRole` |
| Stichworte | zentral | `requireSource` (lib/tags) → `requireEntryRole` |
| Termin eintragen / „Kein Termin“ (Notiz, Link) | zentral | `requireEntryRole(…, { changes: true })` |
| KI-Kurzfassung löschen/neu, Vorschläge übernehmen | zentral | `requireEntryRole` über `SourceScope.archivedAt` |
| Verschieben heraus und hinein, Sammel-Verschieben, MCP `move_item(s)` | zentral; MCP prüft das Ziel vorab (`Places`-Topic `archived` → `ArchivedTopicError`) | Ursprung über `plan*Move` → `requireEntryRole` |
| Dateien, Grafiken, Repos, Git-Push, Commit per MCP, Repo-Token schreiben, Push-Ziel, Spiegel | zentral (Rolle, `placeArchived`) | — (nur über ihr Topic/Projekt archivierbar) |
| Schnellnotiz, Teilen-Ziel, Posteingang, Transfer, Schnelleingang | zentral; Ziele fehlen ohnehin (`listWritablePlaces`) | — |
| Sicherung nach GitHub einrichten/auslösen am Topic | zentral (`canConfigureGithubBackup`/`canRunGithubBackup`) | — |
| Topic ändern, Mitglieder, KI-Zuweisung | `requireTopicManager` → `archiveAllows(…, topicId)` | — |
| Öffentlichen Link anlegen | `canSharePublicly` | `requirePublicShareCreator` (`ArchivedEntryError`) |
| Gesichtet markieren (Eingang) | zentral | archivierte Einträge haben keinen Eingang-Status (`NOT_IN_INBOX`) |

Geprüft in `tests/access/teilarchiv.test.ts` (Regeln) und
`tests/db/teilarchiv.db.test.ts` (je Weg als Eigentümer, Admin, Editor und
API-Key; Vorrang; Wiederherstellen).

## Wo geprüft wird

| Eingang | Akteur entsteht in | Prüfung |
|---|---|---|
| Seiten, Layouts | `requirePageActor` (`lib/auth/session.ts`: Sitzung in der Datenbank, Sperre, MFA) | `loadProjectContent`/`loadTopicContent`, `require…`-Helfer |
| Server Actions | wie Seiten | in den Diensten (`lib/<bereich>/service.ts`) |
| Route-Handler `/api/…` | Sitzung bzw. API-Key | in den Diensten bzw. `require…`-Helfern |
| MCP `/api/mcp` | `actorFromApiKey` je Anfrage | Werkzeugliste nach wirksamem `EDITOR`, Ziel in den Diensten |
| Git `/git/…` | Basic-Auth mit API-Key bzw. Zugriffstoken (`dbr_…`, `actorFromRepoToken`) | `requireGitRepoRole`: Lesen ab `VIEWER`, Push ab `EDITOR`; Token nur am eigenen Repo (Regel 9, [git.md](git.md)) |
| WebSocket `/api/ws` | Sitzungs-Cookie (volle Sitzung inkl. MFA) | Ereignisse nur an Verbindungen mit Leserecht ([server-worker-ereignisse.md](server-worker-ereignisse.md)) |
| Suche | Sitzung bzw. API-Key | `readableScope` direkt im SQL beider Abfragen ([rag-suche.md](rag-suche.md)) |

Wirkung sofort: Rollen und Scopes werden bei jeder Anfrage neu gelesen; es
gibt keinen Zwischenspeicher über eine Anfrage hinaus.

**Je Seitendarstellung gemerkt:** `listVisibleProjects` und
`loadProjectContext` (ohne eigene Verbindung `db`) stecken in React
`cache()`. Eine Seite fragt die Sichten sonst rund zehnmal ab (Layout,
Zähler, Seitenleiste, `readableWhere` in jedem Dienst); so lädt sie jede
Darstellung je Akteur-Objekt (die Sitzung liefert über das ebenfalls
gemerkte `getSessionState` überall dasselbe) bzw. je Akteur und Projekt nur
einmal. Die Liste ist je Aufruf eine Kopie; die Sichten selbst sind geteilt
und werden nicht verändert.

- Gemerkt wird **nur innerhalb einer React-Server-Components-Darstellung**.
  Server Actions führt Next davor und außerhalb des React-Anfragekontexts aus,
  Route-Handler (auch MCP), Git, WebSocket und Worker haben keinen: Dort
  merkt `cache()` nichts, jede Prüfung liest frisch. Wer in einer Action
  Rechte ändert und danach entscheidet, sieht den neuen Stand; die
  Darstellung nach der Action ist ein neuer Kontext.
- Mit Transaktion (`db`) nie gemerkt — dort zählt der Stand der Transaktion.
- Während einer Darstellung ändern Seiten keine Rechte; Rechteänderungen
  laufen nur über Actions und Route-Handler.

## Abhängigkeiten

Datenbank (`ProjectMember`, `TopicMember`, `ApiKeyScope`), `lib/auth`
(Akteur), `lib/errors.ts` (`NotFoundError` → 404, `AccessDeniedError` →
403). Alle Fachbereiche hängen hiervon ab, nicht umgekehrt.

**Tests:** `tests/access/rules.test.ts` (alle Regeln und Grenzfälle),
`tests/db/access.db.test.ts` (Vererbung auf neue Topics zusätzlich in
`tests/db/user-assignments.db.test.ts`), `tests/db/private-projects.db.test.ts`
(private Projekte: Listen, Lesefilter, Suche, Admin-Liste, Löschen,
Benutzerverwaltung, KI-Endpunkt), `e2e/access.spec.ts`,
`e2e/private-projekte.spec.ts`; Verschieben über Projektgrenzen (Ursprung,
Ziel, Viewer, privat, Key-Scopes) `tests/db/move-cross.db.test.ts`;
archivierte Projekte (Regel 7: jeder Schreibweg je Akteur, Git-Push, MCP,
Hintergrundjobs, Wiederherstellen) `tests/db/archive.db.test.ts`,
`e2e/archiv.spec.ts`; Commit per Key (Regel 5b: Schalter, Scope, Nutzerrecht,
Topic/Projekt, Spiegel, Archiv, fremd/privat) `tests/db/mcp-repo-write.db.test.ts`;
Push-Ziel (Regeln, Leser/Bearbeiter/Verwalter/fremd/API-Key/privat,
Rechteverlust der einrichtenden Person, Archiv) `tests/git/push-mirror.test.ts`,
`tests/db/git-push-mirror.db.test.ts`;
öffentliche Teilen-Links (Regel 8) `tests/shares/shares.test.ts`, `tests/db/public-shares.db.test.ts`, `tests/db/public-topic-shares.db.test.ts`, `e2e/teilen-link.spec.ts`, `e2e/teilen-topic.spec.ts`,
Sammelprüfungen gleich Einzelprüfung (Recht verloren, gesperrt, nur Topic, privat, Admin, unbekannt) `tests/db/shares-batch.db.test.ts`;
Lesefilter über mehrere Orte (MCP-Listen gegen den früheren Weg je Ort) `tests/db/mcp-lists.db.test.ts`;
Repo-Zugriffstokens (Regel 9, Ablehnung überall sonst) `tests/access/repo-tokens.test.ts`, `tests/db/repo-tokens.db.test.ts`, `e2e/repo-tokens.spec.ts`;
Merken je Darstellung (einmal geladen, je Akteur-Objekt getrennt, nach
Rechteänderung in einer Action sofort neu, Transaktionen nie gemerkt)
`tests/db/access-request-memo.db.test.ts`.
