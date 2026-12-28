# Posteingang (E-Mail per IMAP)

**Zweck:** E-Mails bzw. ganze E-Mail-Verläufe aus eigenen Postfächern als
Notiz (mit Anhängen als Dateien) in ein Projekt oder Topic übernehmen. Je Nutzer bis zu **5
Postfächer** (`MAIL_ACCOUNTS_MAX`, je mit Bezeichnung wie „Privat“/„Arbeit“),
IMAP mit (App-)Passwort, **nur lesend**. Gezeigt werden je Postfach nur Mails
aus bis zu 10 gewählten Ordnern bzw. Gmail-Labels (auf Wunsch mit
Unterordnern), alle Postfächer in einer Liste. Nichts wird automatisch
übernommen. Code: `lib/mail/`.

## Schalter und Sichtbarkeit

- InstanceSetting `mail.inbox.enabled`, **Standard aus**
  (`lib/mail/settings.ts`). Nur Admins über die Web-Sitzung, Abschnitt in
  **Verwaltung → Administration** (`components/mail/mail-settings-section.tsx`),
  AuditLog `settings.mail_inbox`. Aus = unsichtbar: kein Reiter
  „Posteingang“ in den Einstellungen, kein Menüpunkt, `/posteingang…` und
  `/einstellungen/posteingang` antworten 404, alle Dienste werfen
  `NotFoundError`. Gespeicherte Verbindungen bleiben, werden nicht benutzt.
- Punkt **Posteingang** (Seitenleiste bzw. am Handy „Mehr“) und Kachel auf
  der Übersicht nur, wenn eingeschaltet **und** ein Postfach verbunden ist
  (`mailInboxNavState`). Die Zahl der noch nicht übernommenen Mails
  (`cachedPendingMail`) kommt ausschließlich aus dem Zwischenspeicher der
  Liste — beim Seitenaufruf wird nie IMAP gefragt; ohne frische Liste keine
  Zahl ([oberflaeche.md](oberflaeche.md)).
- Die Datenschutzerklärung folgt dem Schalter ([rechtliches.md](rechtliches.md)).

## Rechte

`canUseMailInbox` (lib/access): nur Web-Sitzung. **API-Keys/MCP haben keinen
Zugriff**; es gibt kein MCP-Werkzeug. Jede Funktion arbeitet ausschließlich mit
den `MailAccount`-Zeilen des Akteurs: Jede Abfrage filtert auf `userId`, eine
fremde Postfach-Id (aus Formular oder Mail-Kennung) ergibt „nicht gefunden“ —
auch für Admins. Übernehmen braucht `EDITOR` am Ziel (geprüft
vorab mit `requireContentRole` und erneut in `createNote`/`createFile`).
Übernommene Notizen und Dateien sind normale Inhalte mit den Rechten ihres Orts.

## Verbindung und Ordner (`lib/mail/account.ts`, `folders.ts`)

- **Postfächer** (`listMailAccounts`, Einstellungen → Posteingang): je Zeile
  Bezeichnung, Benutzer/Host, Zahl der Ordner und Zustand der letzten Prüfung
  bzw. des letzten Abrufs (`lastCheckedAt`, `lastError` — nur fester
  Fehlertext); je Postfach **Bearbeiten** (`?postfach=<id>`: Ordner und
  Zugangsdaten), **Prüfen**, **Entfernen**; **+ Postfach** (`?postfach=neu`).
  Dasselbe Postfach (Host + Benutzer = `mailboxKey`) gibt es je Nutzer nur
  einmal (eindeutiger Index) — daran hängt die Doppel-Erkennung.
- **Prüfen und speichern** (`saveMailAccount`, mit `id` = vorhandenes
  Postfach, ohne = neues, Obergrenze 5): zod-Prüfung, Host
  normalisiert, Port erlaubt, Anmeldung + `LIST`; gespeichert wird erst danach.
  Passwort mit `sealSecret(…, "mail.imap")`; nie an den Browser (Formular
  bleibt leer, Antworten ohne Passwort), nie ins Log (Logger von imapflow aus)
  oder AuditLog (`mail.connect`/`mail.update` nur mit Host und Port). Leeres
  Passwortfeld behält das gespeicherte **nur** beim selben Postfach mit
  gleichem Host, Port und Benutzer — sonst ließe sich das gespeicherte Passwort an einen eigenen
  Server umleiten. Beim ersten Verbinden ist „Brain“ vorgewählt, falls
  vorhanden. Bezeichnung leer = Benutzername.
- **Ordner** (`setMailFolders`, Abschnitt „Ordner und Labels“): Auswahl nur aus
  der aktuellen `LIST` des Servers (live, `listMailFolders`), höchstens 10,
  `\Noselect` (z. B. `[Gmail]`) ausgeblendet und abgelehnt. Gespeichert als JSON
  `{ path, delimiter, subfolders }`. Namen liefert imapflow aus Modified-UTF-7
  dekodiert; sie sind Nutzereingabe (Länge ≤ 500, keine Steuerzeichen, nur als
  Text gezeigt). Verschachtelung nach dem vom Server gemeldeten Trennzeichen
  (`isSubfolder`), Anzeige „Brain › Rechnungen“. „Unterordner einschließen“
  wird bei jedem Abruf gegen die aktuelle Liste aufgelöst (`expandFolders`,
  höchstens 20 Ordner insgesamt; fehlende werden gemeldet).
- **Prüfen** (`checkMailAccount`, Ergebnis am Postfach vermerkt),
  **Entfernen** (`removeMailAccount`: nur diese Zeile und ihr Zwischenspeicher,
  die anderen Postfächer bleiben; AuditLog `mail.disconnect`; geht auch bei
  ausgeschaltetem Posteingang). Die Zuordnungen „übernommen → Notiz“ bleiben.
- Fehler kommen als `MailError` mit Art (`auth`, `tls`, `starttls`, `blocked`,
  `dns`, `connect`, `timeout`, `folder`, `not_found`, `too_large`, `busy`,
  `protocol`) und festem deutschen Text — nie Rohtexte des fremden Servers.

## Abruf: live, nicht im Worker

Liste und Mail werden **beim Aufruf** über IMAP geholt (`lib/mail/inbox.ts`).
Begründung: Der Nutzer will sehen, was gerade im Ordner liegt (er hat die Mail
eben verschoben); ein Worker-Job hätte erst nach seinem Lauf etwas zu zeigen
und müsste Kopfzeilen in der Datenbank halten. Der Worker bleibt unbeteiligt —
kein Risiko lange blockierender Jobs (Issue #60). Jede IMAP-Sitzung
(`withImap`, `lib/mail/imap.ts`) hat harte Grenzen:

| Grenze | Wert |
|---|---|
| Verbindungsaufbau / Begrüßung / Funkstille | 10 s / 10 s / 20 s |
| ganze Sitzung (danach hart geschlossen) | 30 s |
| gleichzeitige Sitzungen | 6 je Nutzer (5 Postfächer parallel + 1 zum Öffnen/Übernehmen), 16 im Prozess, darüber sofort „busy“ (kein Stau) |
| Mails je Ordner / insgesamt in der Liste | die neuesten 100 / 500 |
| Größe einer Mail (Anzeige und Übernahme) | 25 MB (`fetch` mit Teilbereich; IMAP-Literale begrenzt) |
| Anhänge je Mail | 30; je Datei höchstens `MAX_UPLOAD_BYTES` |
| Ratenbegrenzung „Prüfen und speichern“/„Prüfen“ | 10 in 10 min je **Nutzer**, nicht je Postfach (`mailCheck`, gegen Passwort-Raten fremder Server über die Instanz — neue Benutzernamen umgehen sie nicht; reicht für 5 Postfächer mit je einem Fehlversuch) |
| Ratenbegrenzung Abrufe (Liste ohne Zwischenspeicher — ein Aufruf zählt einmal, egal wie viele Postfächer —, Ordnerliste, Mail, Übernehmen) | 60 in 5 min je Nutzer (`mailFetch`) |

**Nur lesend:** Ordner nur per `EXAMINE` (`mailboxOpen(…, { readOnly: true })`),
Inhalte nur per `BODY.PEEK` (imapflow nutzt immer PEEK) — kein `\Seen`. Im Code
gibt es keinen Aufruf, der speichert, verschiebt, löscht, markiert oder
sendet; der Schein-Server prüft das in den Tests (`writes`, `seenCount`).

**Mehrere Postfächer:** Die Liste fragt alle Postfächer **parallel** ab, jedes
in eigener Sitzung mit eigener Frist und eigenem Zwischenspeicher
(`Promise.allSettled`). Die Gesamtzeit ist die des langsamsten Postfachs
(höchstens 30 s), nicht die Summe. Scheitert eines (Anmeldung, Zeitlimit,
unlesbares Passwort …), steht sein Fehler als Zeile über der Liste („Arbeit:
Anmeldung abgelehnt …“) und am Postfach (`lastError`); die übrigen erscheinen
trotzdem.

**Liste:** je Ordner `UID`, `RFC822.SIZE`, `INTERNALDATE`, die Verlaufs-Kennung
des Servers (nur wenn er sie anbietet: Gmail `X-GM-THRID`, `OBJECTID`) und die
Kopfzeilen From/To/Cc/Subject/Date/Message-ID/In-Reply-To/References/Content-Type;
je Postfach zusammengeführt, **gleiche Message-ID nur einmal** (mit allen
Ordnern), dann zu **Verläufen** zusammengefasst (unten), alle Postfächer
gemeinsam neueste zuerst, 25 Einträge je Seite, je Eintrag das Postfach. Filter
`?f=<postfach>` bzw. `?f=<postfach>|<ordner>` (ein Auswahlfeld, Gruppen je
Postfach); ein Verlauf erscheint im Ordner-Filter, sobald eine seiner Mails dort
liegt. Anhänge-Zeichen aus `multipart/mixed` (Schätzung), bei Verläufen über
alle Mails. „übernommen → Notiz“ bzw. „teilweise übernommen (neue Mails)“ aus
`MailImport` (immer frisch, nicht zwischengespeichert). Die Zahl an Seitenleiste
und Kachel zählt Einträge wie die Liste (ein Verlauf zählt, solange eine seiner
Mails nicht übernommen ist).

**Kennung einer Mail** in der Adresse `/posteingang/<ref>`:
`<Postfach-Id>.<Ordner base64url>.<UIDVALIDITY>-<UID>` (`mailRef`). Geöffnet
wird nur, wenn das Postfach dem Akteur gehört, der Ordner zu den gewählten
(samt Unterordnern) gehört und UIDVALIDITY passt. **Kennung eines Verlaufs**
(`threadRef`, `lib/mail/thread.ts`): dieselbe Form mit mehreren UIDs je Ordner
(`_`-getrennt) und mehreren Ordner-Abschnitten — mit einer Mail genau die
Kennung der Mail. Höchstens `MAIL_THREAD_MAX` = 50 Mails (die neuesten) und
`MAIL_THREAD_REF_MAX` = 4000 Zeichen; ältere fehlen dann (Liste zeigt „3+“).
Jede Mail wird wie eine einzelne geprüft (eigenes Postfach, gewählter Ordner,
UIDVALIDITY).

## Verläufe (`lib/mail/thread.ts`)

Mehrere Mails eines Gesprächs stehen als **ein Eintrag** in der Liste (Betreff
der ersten Mail ohne „Re:/AW:“, Absender gekürzt, Datum der jüngsten, Zahl der
Mails, Anhänge-Zeichen, Ordner aller Mails). Schalter **Verläufe
zusammenfassen** (Standard an, je Person in `UserPreference.mailThreads`,
`setMailThreads` nur Web-Sitzung) zeigt notfalls die flache Liste wie bisher.

Regeln (`buildThreads`, rein und vollständig getestet):

1. **Verweise:** Message-ID, In-Reply-To und References verbinden Mails
   (Vereinigung über alle genannten Kennungen). Fehlt eine Zwischen-Mail
   (nicht im gewählten Ordner, gelöscht), hängen die übrigen trotzdem
   zusammen, weil sie dieselbe Kennung nennen. Kennungen ≤ 250 Zeichen, je
   Mail höchstens 30 References (Wurzel und die jüngsten).
2. **Hinweis des Servers:** gleiche Verlaufs-Kennung (Gmail, `OBJECTID`)
   verbindet ebenfalls — nur zusätzlich, nie vorausgesetzt.
3. **Rückfall Betreff** nur für Mails **ohne jeden Verweis**, deren Betreff
   eine Antwort/Weiterleitung ist (`Re:`, `AW:`, `WG:`, `Fwd:`, `Fw:`,
   `Antw:`, `Antwort:`, auch mehrfach/gemischt, mit Zähler `Re[2]:`; Listen-
   Kennzeichen `[…]` am Anfang fallen weg, wenn danach noch Text steht): sie
   schließt an die zeitlich nächste frühere Mail mit **gleichem bereinigtem
   Betreff** (mindestens 3 Zeichen), **gemeinsamem Teilnehmer** (Von/An/Kopie)
   und **höchstens 30 Tagen** Abstand an (15 Minuten Uhren-Toleranz).
   **Grenzen:** Zwei Mails ohne Präfix werden nie über den Betreff verbunden
   (Monatsrechnungen „Rechnung“ bleiben getrennt); eine Antwort ohne Verweise
   UND ohne Präfix bleibt allein; wer zu einem alten Betreff nach über 30
   Tagen „AW:“ schreibt (ohne Verweise), beginnt einen neuen Verlauf.
4. **Nur je Postfach:** über Ordner/Labels desselben Postfachs hinweg ja,
   über Postfächer hinweg nie — die Doppel-Erkennung hängt am Postfach, und
   gleiche Betreffe in „Privat“ und „Arbeit“ sind kein Gespräch.

Alles nur aus dem Speicher-Zwischenspeicher der Liste; In-Reply-To,
References und Teilnehmer-Adressen werden nicht dauerhaft gespeichert.

**Ansicht** (`getInboxThread`, eine IMAP-Sitzung mit der üblichen Frist):
erst Größe/Datum/Kopfzeilen aller Mails, dann vollständig die neuesten 10
(`THREAD_VIEW_FULL`; „Alle Mails laden“ = `?alle=1` lädt alle), zusammen
höchstens 50 MB (`THREAD_BYTES_MAX`); die übrigen sind „nicht geladen“ mit
Link „Einzeln öffnen“. Jüngste Mail oben vollständig, darunter der Verlauf
chronologisch (eingeklappt mit Absender/Datum, `<details>`, ohne
JavaScript). **Zitierter Vortext** (`splitQuotedText`, behutsam) eingeklappt:
„Am … schrieb …:“/„On … wrote:“ (auch zweizeilig), „Name schrieb:“ vor einer
`>`-Zeile, Trenner „-----Ursprüngliche Nachricht-----“, Outlook-Köpfe (Von:
mit mindestens zwei von Gesendet/An/Betreff/Datum darunter, auch nach
Unterstrich-Linie) und ein `>`-Block bis zum Ende. Eingestreute Antworten
und Mails ohne eigenen Text davor (reine Weiterleitung) bleiben ganz.

**Anhänge des Verlaufs** (`collectThreadAttachments`): Prüfwert SHA-256 der
Bytes (gekürzt, `hash`) — gleicher Inhalt nur einmal (erste Mail, mit „in 3
Mails“), gleicher Name mit anderem Inhalt zweimal; Name+Größe allein gilt
nicht als gleich. Eingebettete Bilder, Bilder ≤ 10 KB und typische
Signaturnamen („image001.png“ ≤ 60 KB) sind als „vermutlich Signatur oder
Logo“ gekennzeichnet und zuerst abgewählt. Höchstens 30 je Mail und 60 je
Verlauf; weitere werden gezählt und gemeldet.

## Was wo wie lange liegt

| Daten | Ort | Dauer |
|---|---|---|
| Bezeichnung, Host, Port, Benutzer, Ordnerwahl, letzte Prüfung (Zeit, fester Fehlertext) | DB `MailAccount` (je Postfach eine Zeile) | bis „Entfernen“ des Postfachs (oder Konto gelöscht) |
| Passwort | DB `MailAccount.passwordEnc`, AES-256-GCM (secret-box, Zweck `mail.imap`) | ebenso |
| Kopfzeilen der Liste (Absender, Betreff, Datum, Größe, Ordner, Prüfwert; für Verläufe Message-ID, In-Reply-To/References, Teilnehmer-Adressen, Verlaufs-Kennung des Servers) | Arbeitsspeicher des Server-Prozesses (`lib/mail/cache.ts`), je Postfach | höchstens 5 min; „Aktualisieren“, Speichern, Entfernen und Neustart leeren |
| Text und Anhänge einer Mail | nur im Speicher während der Anfrage | nie gespeichert |
| übernommene Mail | Notiz + Dateien (normale Inhalte) | wie jede Notiz |
| „übernommen → Notiz“ | DB `MailImport`: Nutzer, Prüfwert des Postfachs (SHA-256 Host+Benutzer), Prüfwert der Message-ID (SHA-256; ohne Message-ID aus Ordner+UIDVALIDITY+UID), Notiz | bis die Notiz gelöscht wird (Kaskade) oder das Konto |

## Mail ist nicht vertrauenswürdig (`lib/mail/text.ts`, `parse.ts`)

- Zerlegt mit `mailparser` (ohne dessen HTML-zu-Text, ohne Text-zu-HTML, ohne
  Einbetten von `cid:`-Bildern). Text-Teil bevorzugt; sonst HTML → Text über
  `htmlparser2` (`htmlToMailText`): ohne Kopf, Skripte, Stile; Bilder nur als
  „[Bild: Alternativtext]“, **nie geladen**; Links als „Text <Adresse>“, nur
  http/https/mailto. Das HTML selbst wird verworfen.
- Anzeige nur als React-Textknoten (`components/mail/mail-text.tsx`); Adressen
  (nur http/https/mailto, ohne Zugangsdaten) als Link in neuem Tab mit
  `rel="noopener noreferrer nofollow"`. CSP unverändert, der Browser lädt nichts
  von außen (E2E geprüft).
- Kopfzeilen (Betreff, Namen, Adressen): einzeilig, ohne Steuer-, unsichtbare
  und Richtungszeichen (Bidi-Fälschungen), begrenzt (Betreff 300, Name 200,
  Adresse 320, höchstens 50 Adressen).
- Anhänge: Dateiname nur letzter Bestandteil (kein `/` oder `\`), ohne
  Steuer-/Richtungszeichen und führende Punkte, ≤ 180 Zeichen, sonst
  „anhang-N.endung“. Typ wie beim Upload: aus der Endung (`guessMimeType`),
  Angabe der Mail nur Rückfall; Auslieferung wie jede Datei.

## Übernehmen (`lib/mail/import.ts`)

Ziel aus `listWritablePlaces` (Projekt bzw. Topic mit EDITOR), Titel (Vorgabe
Betreff), Anhänge (eingebettete zuerst abgewählt). Die Mail wird frisch geholt;
jeder gewählte Anhang → `createFile` in den Ordner „E-Mail-Anhänge“ (gleicher
Name → „name (2).ext“), dann `createNote` mit Markdown: Kopf Von/An/Kopie/
Datum/Betreff (entschärft, Datum als Inline-Code, damit die Termin-Erkennung
das Empfangsdatum nicht als Termin vorschlägt), Text (eingebettete
Markdown-Bilder `![` entschärft — sonst lüde die Notiz Zählpixel), Anhänge als
`/verweis/datei/<id>` (daraus „Verwendet in“). Scheitert die Notiz, werden die
schon angelegten Dateien wieder gelöscht. Danach `MailImport` und AuditLog
`mail.import` (Notiz, Zahl der Dateien, „erneut“ — ohne Betreff/Absender).
Index, Termin-Erkennung und KI-Kurzfassung laufen über die Notiz wie immer.
**Doppelt:** gleiche Message-ID im gleichen Postfach → `status: "duplicate"`
mit Link zur vorhandenen Notiz; **Trotzdem erneut übernehmen** (`again`) legt
bewusst eine weitere an.

**Verlauf übernehmen** (`ref` = Kennung des Verlaufs, zod: Länge und Aufbau
über `parseThreadRef`; Anhänge als Prüfwert oder Position): Alle Mails werden
frisch geholt (höchstens 50 MB zusammen, eine Sitzung); es entsteht **eine**
Notiz: Kopf Betreff, Teilnehmer, Zeitraum (Daten als Inline-Code), Zahl der
Mails; je Mail chronologisch eine Zwischenüberschrift „`Datum` — Absender“,
An/Kopie, Betreff nur wenn abweichend, der Text. Zitierter Vortext fällt
**nur** weg, wenn er eine frühere Mail des Verlaufs wiederholt
(`quotesEarlierMail`) — mit Hinweis „Zitierter Text der vorherigen Mail
ausgelassen.“; einklappen kann der Markdown-Baustein nicht (kein HTML).
Weiterleitungen und fremde Zitate bleiben ganz. Anhänge ohne Dubletten wie
oben, einmal verlinkt. Mails, die nicht mitkommen (zu groß, nicht mehr im
Ordner, Verlauf zu groß), stehen in der Notiz. `MailImport` bekommt **je
Mail** eine Zeile mit derselben Notiz; AuditLog mit Zahl der Mails.

- **Teilweise übernommen:** Sind nur einige Mails eines Verlaufs übernommen
  (neue Antwort seit der Übernahme oder früher einzeln übernommene Mail —
  bestehende Zuordnungen werden nicht migriert, nur so eingeordnet), zeigt die
  Liste „teilweise übernommen (neue Mails)“, Übernehmen liefert
  `status: "partial"`. **Neue Mails zur Notiz hinzufügen** (`mode: "append"`,
  `noteId`): nur an eine Notiz, in die schon Mails DIESES Verlaufs übernommen
  wurden (sonst Fehler), nur die noch nicht übernommenen Mails, nur Anhänge,
  die im Verlauf neu sind; angehängt über `updateNote` mit `baseVersion` (die
  beim Lesen gültige Version — wurde die Notiz dazwischen geändert, bricht
  der Notiz-Dienst ab) → neue Version. Liegt die Notiz in einem öffentlich
  geteilten Topic, steht über dem Knopf der Hinweis
  ([teilen-links.md](teilen-links.md#oberfläche)). **Als neue Notiz übernehmen**
  (`again`) nimmt den ganzen Verlauf.
- Eine einzelne Mail (Verlauf mit einer Mail) wird genau wie bisher übernommen.

## SSRF und Transport (`lib/mail/target.ts`)

- Host: nur Name oder IP (kein Schema, Pfad, `@`, Port), IDN als Punycode.
- Ports: nur 993 (TLS von Anfang an) und 143 (**STARTTLS Pflicht**,
  `doSTARTTLS: true` — ohne STARTTLS bricht die Verbindung vor der Anmeldung
  ab, nie Klartext-Anmeldung).
- Auflösung über `resolvePublicHost` (gemeinsam mit dem Link-Abruf,
  `lib/bookmarks/fetch-http.ts`): jede Adresse öffentlich, interne Namen
  gesperrt. Verbunden wird mit **genau der geprüften Adresse** (IP als Host an
  imapflow), SNI und Zertifikatsprüfung gegen den Hostnamen (`servername`) —
  kein zweites DNS, kein Rebinding. `rejectUnauthorized`, mindestens TLS 1.2.
- Test-Ausnahme: `MAIL_IMAP_TEST_ORIGIN=127.0.0.1:<port>` und
  `MAIL_IMAP_TEST_CA` (PEM) — nur mit `_e2e`/`_test`-Datenbank.

## Migrationen

`20261215100000_posteingang` (Tabellen `MailAccount`, `MailImport`) und
`20261217100000_posteingang_mehrere` (rein ergänzend: Eindeutigkeit je Nutzer
entfällt, stattdessen je Nutzer + `mailboxKey`; Spalten `label` — vorhandene
Zeilen bekommen den Benutzernamen bzw. Host — und `lastError`). `MailImport`
bleibt unverändert: `mailboxKey` (Host + Benutzer) unterscheidet die
Postfächer eines Nutzers eindeutig, weil derselbe Schlüssel je Nutzer nur
einmal vorkommen darf. `20261225100000_mail_verlauf` (rein ergänzend): Spalte
`UserPreference.mailThreads` (Standard `true`). Verläufe brauchen sonst keine
Tabelle — `MailImport` hält je Mail die Notiz.

## Abhängigkeiten

`imapflow` (MIT, IMAP-Client), `mailparser` (MIT, MIME). Beide vom selben
Autor gepflegt (Nodemailer/EmailEngine), aktuelle Versionen, `npm audit` ohne
Befund. Bewusst kein eigener IMAP-Client.

## Seiten

`/einstellungen/posteingang` (Verbindung, Ordner, Anleitung App-Passwort inkl.
Gmail), `/posteingang[?seite=&ordner=]` (Liste, Aktualisieren, Filter),
`/posteingang/<ref>` (Mail, Übernehmen). Server Actions in
`app/(app)/einstellungen/posteingang/actions.ts` und
`app/(app)/posteingang/actions.ts`. Hilfe: [Posteingang](../anwender/20-posteingang.md).

## Tests

- `tests/mail/text.test.ts`: HTML → Text, Kopfzeilen, Links, Dateinamen,
  Notiz-Markdown, Prüfwerte, Ordner (Unterordner, Noselect, Kennung), SSRF
  (interne Adressen, gemischtes DNS, nur einmal aufgelöst, Ports, Test-Ausnahme),
  Fehlerbilder.
- `tests/mail/imap.test.ts` gegen den Schein-IMAP-Server
  (`scripts/imap-fake.mjs`, eigenes selbst ausgestelltes Zertifikat): EXAMINE
  statt SELECT, PEEK, nichts geändert, falsches Passwort, fehlender Ordner,
  Zertifikatsfehler, Sperre ohne Test-Ausnahme, Frist, Gleichzeitigkeit,
  verschachtelte Ordner, Modified-UTF-7, Noselect.
- `tests/db/mail.db.test.ts`: Schalter, API-Key, Passwort verschlüsselt und nie
  in Antworten/AuditLog, Ordnerwahl, Liste mit derselben Mail in zwei Labels,
  Filter, Zwischenspeicher, Mail ansehen, Übernahme mit Rechten/Datei/Verweis,
  doppelt, erneut, fremder Nutzer/Admin, Entfernen, Ratenbegrenzung; mehrere
  Postfächer: Obergrenze, gleiches Postfach nur einmal, fremde Postfach-Id
  unsichtbar, zwei Postfächer in einer Liste, eines mit abgelehnter Anmeldung
  bzw. unlesbarem Passwort blockiert das andere nicht, Übernahme aus beiden,
  Entfernen eines lässt das andere unberührt.
- `tests/mail/thread.test.ts`: Verlaufsbildung (Verweise, fehlende
  Zwischen-Mail, Server-Hinweis, Betreff-Rückfall mit Gegenbeispielen,
  mehrere Ordner), Betreff-Bereinigung, Kennung eines Verlaufs (Grenzen),
  Zitat-Erkennung, Anhang-Dubletten, Markdown der Verlaufsnotiz und des
  Anhängens, Eingabeprüfung mit langen Kennungen.
- `tests/db/mail.db.test.ts` (Verläufe; drittes Konto im Schein-Server mit
  einem Verlauf über zwei Ordner und wiederholter PDF): Liste gruppiert,
  Ordner-Filter, Schalter je Person (API-Key nicht), Ansicht mit Zitat und
  Anhängen ohne Dubletten, Übernahme als eine Notiz, doppelt, neue Mail →
  „teilweise“ → anhängen (neue Version), fremde Notiz abgelehnt, früher
  einzeln übernommene Mail.
- `tests/misc/legal.test.ts`: Datenschutzerklärung folgt dem Schalter.
- `e2e/posteingang.spec.ts` (`@pflicht`): einschalten, zwei Postfächer
  verbinden (zweites Konto im Schein-Server), Filter nach Postfach, Übernahme aus
  beiden, ein Postfach entfernen, Labels wählen,
  Liste, Filter, HTML-Mail als Text ohne `<img>` und ohne fremde Abrufe,
  Übernahme ins Topic mit Anhang, „übernommen“, doppelt, Verlauf aus drei
  Mails als ein Eintrag (Detail eingeklappt, Zitat, Anhang einmal, Übernahme
  als eine Notiz), Schalter „Verläufe zusammenfassen“, mobil, ausschalten.

**Nicht geprüft:** echte Anbieter (Gmail, GMX, Web.de, iCloud, Outlook) — ihre
App-Passwort-Abläufe, Label-Einstellungen, Ordnernamen, Fehlertexte und
Grenzen kennt nur der Schein-Server nicht. STARTTLS auf Port 143 ist nur über
die Optionen an imapflow abgesichert, nicht gegen einen Server getestet.
Verläufe: `X-GM-THRID`/`OBJECTID` nur über imapflow, nicht gegen Gmail
geprüft (der Schein-Server bietet sie nicht an); die Zitat-Erkennung kennt
nur die üblichen deutschen/englischen Formen.

## Ortswahl und Archiv

Das Ziel der Übernahme wählt die Ortswahl `PlacePicker`
([oberflaeche.md](oberflaeche.md#ortswahl)); Feld `target` unverändert,
ohne JavaScript das bisherige `<select>`. Archivierte Projekte sind kein
Ziel (`listWritablePlaces`; `importMail` lehnt über `requireContentRole`
mit „archiviert und schreibgeschützt“ ab).
