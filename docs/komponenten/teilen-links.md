# Öffentliche Teilen-Links

**Zweck:** Einen Inhalt (Notiz, gespeicherter Link, Datei, Grafik) oder ein
ganzes Topic Menschen **ohne Konto** zeigen — über eine Adresse `/s/<token>`
mit langer Zufallskennung, nur lesend, immer im aktuellen Stand, optional mit
Passwort und Ablauf (Issues #96 und #158). Erste Funktion, die Inhalte ohne Anmeldung ausliefert:
Sicherheit hat Vorrang vor Komfort.

## Entscheidungen des Eigentümers

- Teilbar sind **Notizen**, **gespeicherte Links** (Modell Bookmark) und seit
  dem 27.12.2026 (Issue #158) **Dateien**, **Grafiken** (Mermaid, Excalidraw)
  und **Topics als Ganzes**. Nicht teilbar: Projekte und **Repositories** —
  ein Repo erscheint auch im geteilten Topic nicht.
- Ein geteiltes Topic zeigt **immer den aktuellen Inhalt**, auch später
  Hinzugefügtes; **einzeln Archiviertes ist ausgeblendet**. Verweise zwischen
  seinen Einträgen sind für Besucher klickbar, nach außen nicht. Wer etwas in
  ein geteiltes Topic verschiebt, bekommt einen Hinweis.
- **28.12.2026 — Anlegen und Wiederherstellen** in einem geteilten Topic
  (Issue #160): deutlicher Hinweis am Formular bzw. Knopf, **kein Stopp und
  keine Rückfrage**. KI-Assistenten bekommen denselben Satz im Ergebnis.
- **30.12.2026 — HTML-Vorschau auch hier** (Issue #184): Besucher können
  HTML-Dateien wie in der App abgeschottet ausführen.
- **28.12.2026 — Überall beim Bearbeiten** (Issue #162): derselbe Hinweis auch
  beim Ändern vorhandener Einträge in einem geteilten Topic, ebenfalls ohne
  Stopp und ohne Rückfrage.
- Der Link zeigt **immer den aktuellen Stand**.
- Anlegen darf, **wer bearbeiten darf**; in privaten Projekten nur der
  Eigentümer. **Nie per MCP/API-Key.**
- **Instanz-Schalter** in der Administration, **Standard aus**. Aus: Die
  Funktion ist unsichtbar und jeder vorhandene Link liefert 404; nach dem
  Wiedereinschalten gelten die Links wieder (sofern nicht abgelaufen oder
  widerrufen). `isPublicSharingEnabled` gilt je Seitendarstellung (React
  `cache()`, gleiche Regel wie `listVisibleProjects` in
  [rechte.md](rechte.md)): außerhalb einer Darstellung und in Transaktionen
  immer frisch gelesen, Umschalten wirkt ab der nächsten Darstellung.
- **15.12.2026 — Adressen bleiben abrufbar, eigener Menüpunkt:** Die
  frühere Entscheidung „Token genau einmal zeigen, nur den Hash speichern“
  ist aufgehoben. Die App speichert das Token zusätzlich **verschlüsselt**
  und zeigt dem **Ersteller** die Adresse samt QR-Code in der
  Freigabeverwaltung, solange der Link gilt. Die Verwaltung ist ein eigener
  Hauptmenüpunkt **„Freigaben“** (`/freigaben`) statt „Einstellungen →
  Geteilte Links“. Abwägung: bequemer Zugriff auf die eigenen Adressen gegen
  das Risiko, dass ein Datenbankauszug **zusammen mit** `AUTH_SECRET` die
  aktiven Links verrät (siehe Bedrohungen und offene Grenzen).

## Rechte (Regel 8, `lib/access`)

- **Anlegen** (`canSharePublicly`, `requirePublicShareCreator`): Web-Sitzung
  **und** Schalter an **und** Ort nicht archiviert **und** wirksame Rolle
  am Ort mindestens `EDITOR` — in einem privaten Projekt nur der Eigentümer
  (auch kein Projekt-Manager, kein Admin). Für ein
  **ganzes Topic** gilt dieselbe Schwelle (Entscheidung des Eigentümers vom
  27.12.2026), obwohl der Link auch zeigt, was andere dort später ablegen; der
  Hinweis auf der Teilen-Seite sagt das deutlich.
- **Was ein Link zeigt** (`publicShareCovers`, für Listen `publicTopicWhere`):
  die eine Entscheidung für jede öffentliche Auslieferung, je Anfrage am Stand
  der Datenbank. Einzelner Inhalt: genau dieser, solange er am Ort der Freigabe
  liegt (auch, wenn er später archiviert wird — bestehende Links laufen weiter).
  Topic: jeder Eintrag, der jetzt in genau diesem Topic liegt und nicht einzeln
  archiviert ist; Dateien im Ordner „Notizen-Anhänge“ nur, solange eine
  sichtbare Notiz des Topics auf sie verweist — sonst bliebe das Bild einer
  archivierten Notiz abrufbar.
- **Gültig beim Abruf** (`publicShareCreatorEntitled`,
  `publicShareStillEntitled`): Der Ersteller muss den Link jetzt noch anlegen
  dürfen — Archiv ausgenommen, gesperrt oder
  gelöscht nie. Verliert er sein
  Recht, **ruht** der Link (404), solange das so ist. Listen (Freigaben,
  Mitglieder-Seite, Etikett) bewerten „ruht“ gesammelt
  (`stillEntitledPublicShareIds`: Ersteller in einer Abfrage, Kontext je
  Ersteller und Projekt einmal) mit derselben Entscheidung, Verwalten und
  Adresse aus einem Kontext je Projekt (`manageablePublicShares`).
- **Verwalten** (Liste mit Abrufen ansehen, widerrufen;
  `canManagePublicShare`, `filterManageablePublicShares`): der Ersteller,
  solange er den Ort lesen darf, und wer den Ort verwaltet (`MANAGER`, Admin
  nur in nicht privaten Projekten). Nur Web-Sitzung. Widerrufen geht auch
  im Archiv (verringert, was öffentlich ist).
- **Adresse wieder anzeigen** (`canSeePublicShareAddress`,
  `filterPublicSharesWithVisibleAddress`): nur der **Ersteller**, nur
  Web-Sitzung, nur solange er den Link verwalten darf. Verwalter und Admins
  sehen fremde Links ohne Adresse und können sie widerrufen; API-Keys/MCP
  nie. Die Entscheidung fällt im Dienst (`ShareListItem.address` fehlt für
  alle anderen), nicht erst in der Oberfläche.
- Das **Etikett** „Öffentlich geteilt“ (mit Ablauf) sieht jeder, der den
  Inhalt lesen darf.

## Verhalten

**Token:** 32 Bytes aus `crypto.randomBytes` (256 Bit), base64url, 43
Zeichen. Gesucht wird beim Abruf nur über `tokenHash` = SHA-256
(eindeutiger Index); der öffentliche Lesepfad kennt nichts anderes.
Zusätzlich liegt das Token seit dem 15.12.2026 in `tokenSealed`,
verschlüsselt mit `sealSecret` (`lib/crypto/secret-box.ts`, AES-256-GCM,
Schlüssel per HKDF aus `AUTH_SECRET`, eigener Zweck `share.token` — als
anderes Geheimnis nicht zu öffnen). Klartext nie in Datenbank, Log oder
AuditLog.

**Adresse in Listen** (`ShareListItem.address`, nur für den Ersteller):
`available` mit Pfad `/s/<token>`; `unknown`, wenn die Spalte leer ist
(Link vor dem 15.12.2026 angelegt) oder der Link abgelaufen ist; `unreadable`,
wenn das Entschlüsseln scheitert (`SecretBoxError`, z. B. nach Änderung von
`AUTH_SECRET`). In beiden Fehlerfällen kein Seitenfehler, sondern ein
Hinweis — der Link gilt weiter; wer die Adresse braucht, legt einen neuen
an und widerruft den alten. Die volle Adresse setzt die Oberfläche aus
`publicBaseUrl()` (bzw. der Herkunft des Browsers) und dem Pfad zusammen.

**Passwort (optional):** mindestens 8 Zeichen, gespeichert als scrypt
(N = 2¹⁵, r = 8, p = 1) mit 16 Byte Salt, nie wieder angezeigt. Formular auf
`/s/<token>` → `POST /s/<token>/zugang`. Richtig: Cookie `db_share_access`
(HttpOnly, SameSite=Lax, Secure bei https, Pfad `/s/<token>`, 2 Stunden),
Wert `v1.<id>.<ablauf>.<HMAC>` mit eigenem, per HKDF aus `AUTH_SECRET`
abgeleiteten Schlüssel über Link-Id, Ablauf **und** Passwort-Hash — für
keinen anderen Link gültig. Falsch, unbekannter Link oder Link ohne Passwort:
dieselbe Weiterleitung nach gleich teurer Rechnung. Nie über
Query-Parameter.

**Gültigkeit beim Anlegen:** 1 Tag, 7 Tage (Vorgabe), 30 Tage, bis zu einem
Datum (höchstens ein Jahr, gilt bis Tagesende UTC) oder unbegrenzt (mit
Hinweis „gilt, bis du widerrufst“).

**Öffentlicher Lesepfad** (`lib/shares/public.ts`): eigener, enger Weg ohne
Akteur des Lesers, ohne `readableWhere` und ohne die Dienste aus
`lib/content`/`lib/bookmarks`/`lib/diagrams`. Er lädt nur mit festen Feldern,
und jeden Eintrag nur über `loadEntry`, das `publicShareCovers` fragt. Gültig nur, wenn alles stimmt: Token-Format, Schalter an, Eintrag
gefunden, nicht widerrufen, nicht abgelaufen, Inhalt **noch am Ort der
Freigabe**, Ersteller berechtigt. Jeder Fehlschlag ergibt dieselbe 404-Seite
(`app/s/[token]/not-found.tsx`).

**Was die Seite zeigt:**

| Art | Ausgeliefert | Bewusst nicht |
|---|---|---|
| Notiz | Titel, Stand (Datum), Markdown über den vorhandenen Renderer (rehype-sanitize), Codeblöcke, Mermaid (im Browser, CSP unverändert), Checkboxen nur angezeigt | Autoren, E-Mail-Adressen, Projekt/Topic, Versionen, „Verwendet in“, Aufgaben-Zuweisungen, Anmerkungen zu Aufgaben, Termine, KI-Kurzfassung, interne Adressen |
| Gespeicherter Link | Titel, Adresse (externer Link `noopener noreferrer nofollow`), Beschreibung | abgerufener Seitentext und -titel (fremder Inhalt, nicht vom Ersteller geprüft) |
| Datei | Name, Größe, Stand, „Herunterladen“; Vorschau wie in der App: Rasterbild, PDF im eigenen Betrachter (pdf.js), Ton/Video, Text, Markdown, Quelltext (auch HTML und SVG), höchstens 512 KB; HTML bis 5 MB läuft nach Klick auf „Vorschau“ abgeschottet | Ordner, ältere Versionen, Transkript, Kurzfassung, erkannter Text |
| Grafik | Titel, Stand, Bild: Mermaid wie in Notizen, Excalidraw im Browser zu einem PNG gezeichnet | Excalidraw: gelöschte Elemente, Adressen an Elementen, eigene Daten, ungenutzte Bilder (`publicScene`, serverseitig entfernt) |
| Topic | Name, Beschreibung, je Art eine Liste (100 je Seite, `?notizen=2` usw.) mit Titel und Stand, Adresse bzw. Ordner und Größe; jeder Eintrag auf eigener Seite wie oben, mit Rücksprung | Projekt, Repos, einzeln Archiviertes (ohne Hinweis, dass es etwas gibt), Aufgabenliste, Personen; Anhänge stehen nur in ihrer Notiz, nicht in der Dateiliste |

Mermaid zeichnet der Browser aus dem Quelltext — Besucher bekommen ihn also
samt Kommentaren (`%%`), bei Grafiken wie bei Notizen.

**Einträge eines Topics:** `/s/<token>/eintrag/<notiz|link|datei|grafik>/<id>`
(`resolvePublicEntry`). Nur bei Freigaben der Art `TOPIC`; fremde, archivierte
und unbekannte Ids sowie Ids unter falscher Art ergeben dieselbe 404. Fehlt das
Passwort, leitet die Seite zum Formular auf `/s/<token>` um, ohne den Eintrag
anzusehen — die Antwort verrät nicht, ob es ihn gibt. Das Zugangs-Cookie gilt
über seinen Pfad auch hier. Jede geöffnete Seite zählt als Abruf.

**Adressen in der Notiz** (`lib/shares/render.ts`): Verweise auf Dateien, die
ausgeliefert werden dürfen, werden zu `/s/<token>/datei/<id>`, im geteilten
Topic Verweise auf Einträge, die es selbst zeigt (`publicLinksOf`), zu deren
Eintragsseite; alle anderen internen Adressen (`/verweis/…`, `/projekte/…`, `/api/…`, relative Pfade,
absolute Adressen der eigenen Herkunft) werden **reiner Text** bzw. der
Alternativtext eines Bildes. Externe Links bleiben, **externe Bilder werden
nicht geladen** (Abrufende schicken Dritten nichts ungefragt).

Der Linktext bleibt dabei stehen, wie ihn die Notiz enthält.

**Dateien** (streng): `GET /s/<token>/datei/<id>` liefert bei einer geteilten
Datei genau diese, bei einem Topic jede Datei, die es zeigt, bei einer
einzeln geteilten **Notiz** eine Datei nur, wenn (1) der **aktuelle** Notiztext auf sie verweist — bei jedem
Abruf neu über den Parser `referencesOf` — und (2) sie am **selben Ort** liegt
wie die Notiz (gleiches Projekt und Topic). Damit ist ihre Leserschaft die der
Notiz, und der Ersteller darf sie lesen. Nur die aktuelle Fassung. Rasterbilder
inline mit Sandbox-CSP (`?download=1`: als Download), Ton und Video nur mit
`?abspielen=1` ebenso (für den Player, mit Range), alles andere (auch PDF, SVG,
HTML) immer als Download `application/octet-stream` — das PDF holt der
Betrachter der Seite per fetch, in einem Stück, damit nicht jedes Teilstück in
die Abrufgrenze zählt; immer `nosniff`, `no-store`, `no-referrer`.

**HTML-Vorschau:** `GET /s/<token>/vorschau/<id>` prüft wie die Dateiroute
(`publicPreviewTicket`; Nicht-HTML und über 5 MB: dieselbe 404) und leitet auf
`/s/vorschau/<ticket>` weiter, damit das HTML das Token nicht aus seiner Adresse
lesen kann. Das Ticket gilt eine Minute; `resolvePublicPreview` prüft die
Freigabe beim Einlösen erneut. Einzelheiten und Grenzen:
[sicherheit.md](sicherheit.md#html-vorschau).

**Kopfzeilen der Seite:** `X-Robots-Tag: noindex, nofollow` und
`Referrer-Policy: no-referrer` (`next.config.mjs` für `/s/:path*`), dazu
`<meta name="robots">` und `<meta name="referrer">`; Next.js sendet für die
dynamische Seite `Cache-Control: private, no-cache, no-store, …`. CSP wie
überall (Proxy, Nonce) ohne Ausnahme. Kein App-Rahmen, kein Service Worker
(`PwaRegister` überspringt `/s/`), Fußzeile „Geteilt über Digital Brain“ mit
Link zur Datenschutzerklärung.

**Ratenbegrenzung** (`lib/rate-limit.ts`, je Client-Adresse nach
`TRUST_PROXY`): `shareView` 240/min (Seiten, Einträge und Dateien), `shareMiss` 20 in 10
min (danach ist für diese Adresse **jeder** Link 404 — Raten lohnt nicht,
und die Antwort unterscheidet nichts), `sharePasswordLink` 10 in 15 min je
Link, `sharePasswordClient` 20 in 15 min je Absender (danach „bitte warten“,
ohne das Passwort zu prüfen), `shareCreate` 30 in 10 min je Nutzer. Beim
Passwort wird **vor** der scrypt-Prüfung gezählt (ohne await zwischen
Grenzprüfung und Zählen), ein richtiges Passwort gibt seine Zählung zurück:
Auch ein Schwall gleichzeitiger Versuche prüft höchstens so viele Passwörter,
wie die Grenze erlaubt, und erfolgreiche Leser verbrauchen sie nicht. Nur
mehr als 10 *gleichzeitig* laufende Prüfungen auf einem Link bekämen
„bitte warten“.

## Lebenszyklus

| Ereignis | Wirkung |
|---|---|
| Widerrufen (Ersteller, Verwalter) | sofort erloschen (`REVOKED`), gespeicherte Adresse in derselben Änderung gelöscht, Audit `share.revoke` |
| Abgelaufen | 404 ab dem Zeitpunkt; die Adresse wird nicht mehr ausgeliefert und beim nächsten täglichen Aufräumen gelöscht |
| Inhalt gelöscht | Zeile per Kaskade weg, vorher Audit `share.end` (`DELETED`) |
| Inhalt verschoben (auch im Projekt; bei Dateien nicht der bloße Ordnerwechsel) | erloschen (`MOVED`) — andere Leserschaft, neu teilen ist eine bewusste Entscheidung; die Rückfrage des Verschiebens nennt es. Zusätzlich prüft der Abruf, dass der Inhalt noch am Ort der Freigabe liegt |
| Projekt privat geschaltet | Links anderer als des Eigentümers erlöschen **endgültig** (`PROJECT_PRIVATE`) — sonst würden sie beim Wieder-Öffnen unbemerkt wieder gültig |
| Projekt oder Topic archiviert | bestehende Links (auch auf das Topic selbst) laufen bis zum Ablauf weiter, neue nicht anlegbar |
| Eintrag im geteilten Topic archiviert, gelöscht, hinausverschoben | sofort nicht mehr über das Topic sichtbar; wiederhergestellt oder hineinverschoben: sofort sichtbar. Die Freigabe des Topics bleibt |
| Topic gelöscht | Zeilen per Kaskade weg, vorher Audit `share.end` (`DELETED`) für den Link auf das Topic und die auf seine Inhalte |
| Ersteller gesperrt | alle seine Links erlöschen (`CREATOR_BLOCKED`), Entsperren bringt sie nicht zurück |
| Ersteller gelöscht | Zeilen per Kaskade weg |
| Ersteller verliert sein Recht am Ort | Link ruht (404), solange das so ist; Listen zeigen „Ruht“ |
| Schalter aus | alle 404; nach dem Einschalten wieder gültig |
| Aufräumen | `maintenance.cleanup` leert täglich `tokenSealed` abgelaufener (und vorsorglich beendeter) Links (`forgetEndedShareAddresses`) und löscht Einträge 30 Tage nach Ende/Ablauf |

Jedes Ende über `endShares` (Verschieben, Privat-Schalten, Sperren) setzt
wie das Widerrufen `tokenSealed` auf null — beim Löschen verschwindet die
Zeile ohnehin.

## Bedrohungen und Gegenmaßnahmen

| Bedrohung | Maßnahme | Test |
|---|---|---|
| Token erraten | 256 Bit Zufall; Fehlschläge je Client begrenzt, danach jeder Link 404 | `tests/shares/shares.test.ts`, `tests/db/public-shares.db.test.ts` („Abgrasen“) |
| Datenbank- oder Sicherungsauszug verrät Links | Token nur als SHA-256 und **verschlüsselt** (`share.token`, Schlüssel aus `AUTH_SECRET`, das nicht in der Datenbank liegt); Passwort nur scrypt; nichts davon im AuditLog; Adresse beendeter und abgelaufener Links gelöscht. **Grenze:** Auszug **plus** `AUTH_SECRET` verrät alle aktiven Links | db-Test „Token als Hash und nur verschlüsselt“, „Aufräumen: abgelaufene vergessen ihre Adresse“ |
| Verwalter, Admin oder KI-Assistent sammelt fremde Adressen ein | Adresse nur für den Ersteller per Web-Sitzung (`canSeePublicShareAddress`), der Dienst liefert sie sonst nicht | `shares.test.ts` („Adresse sehen“), db-Test „Adresse: nur der Ersteller“ |
| `AUTH_SECRET` geändert | Adresse „nicht lesbar“ als Hinweis, kein Fehler; der Link gilt weiter (Abruf nur über den Hash) | db-Test „nicht lesbar“ |
| Antwort verrät, ob ein Link existiert/abgelaufen/widerrufen ist | immer dieselbe 404-Seite, auch bei ausgeschaltetem Schalter; Passwortformular antwortet bei unbekannt und falsch gleich, gleich teure Rechnung | db-Test „immer dasselbe missing“, Passwort-Test; E2E vergleicht 404-Text |
| Passwort durchprobieren | scrypt, Grenze je Link und je Absender, danach Wartezeit ohne Prüfung | db-Test „Passwort … Ratenbegrenzung“ |
| Cookie eines Links für einen anderen nutzen | HMAC über Link-Id und Passwort-Hash, Pfad `/s/<token>`, 2 h | `shares.test.ts`, db-Test |
| Öffentliche Seite verrät Struktur (Projekte, Ids, Autoren) | eigener Lesepfad mit festen Feldern; interne Adressen werden Text | db-Test „HTML … keine internen Adressen“, E2E |
| Über die Datei-Route fremde Dateien laden | nur im aktuellen Text verwiesen und am selben Ort; Entfernen wirkt sofort | db-Test „Dateien“, E2E (fremde Id 404) |
| Aktive Inhalte (HTML/SVG) über die Datei-Route | nur Rasterbilder (und Ton/Video für den Player) inline mit Sandbox-CSP, sonst Download, `nosniff`; SVG nur als Quelltext, HTML nur über den eigenen Endpunkt in einer Sandbox ohne Netz und ohne Token in der Adresse | db-Test „HTML- und SVG-Dateien“, `html-preview.db.test.ts`, `e2e/html-vorschau.spec.ts` |
| Über ein geteiltes Topic Fremdes, Archiviertes oder Repos lesen (Ids raten) | jede Seite und Datei je Anfrage über `publicShareCovers`; Repos sind keine Art; Anhänge archivierter Notizen gesperrt | `shares.test.ts` („was ein Link zeigt“), `public-topic-shares.db.test.ts` |
| Jemand legt etwas ab, ohne zu wissen, dass das Topic öffentlich ist | Etikett am Topic und an jedem Inhalt darin; Hinweis beim Anlegen, Bearbeiten und Wiederherstellen (Formular, MCP-Antwort, `publiclyShared` in `list_projects`) und beim Verschieben (Rückfrage, Sammel-Vorschau, MCP-Antwort); Verwalter sehen und widerrufen den Link auf der Mitglieder-Seite | db-Test „Hinweis beim Verschieben“, „MCP“, `public-topic-notice.db.test.ts` |
| Excalidraw verrät Gelöschtes | `publicScene` entfernt es vor der Auslieferung | `shares.test.ts` („Excalidraw für Besucher“) |
| XSS in der Notiz | vorhandener Renderer ohne rohes HTML, rehype-sanitize, strenge CSP ohne Ausnahme | db-Test (`<script>` fehlt), E2E-Auswertung der CSP-Verstöße |
| Token wandert über Referrer zu Dritten | `Referrer-Policy: no-referrer` + Meta, externe Links `noreferrer`, keine externen Bilder | E2E Kopfzeilen und `rel` |
| Suchmaschinen indexieren | `X-Robots-Tag` und `<meta name="robots">` | E2E |
| Zwischenspeicher halten Inhalte nach Widerruf | `no-store` auf Seite und Dateien | E2E |
| KI-Assistent stellt Inhalte ins Netz | Anlegen nie per API-Key, kein MCP-Werkzeug | `shares.test.ts`, db-Test Rechte |
| Inhalt wandert in andere Leserschaft, Link bleibt | Verschieben beendet Links, Abruf prüft den Ort | db-Test Lebenszyklus |
| Admin/Manager teilt privates Projekt | privat nur der Eigentümer; Privat-Schalten beendet fremde Links | `shares.test.ts`, db-Test |
| Gesperrte Person hält Inhalte offen | Sperren beendet ihre Links; Abruf prüft den Ersteller | db-Test Lebenszyklus |
| Token in Logs | App schreibt keine Adressen ins Log, Fehler der Datei-Route werden verschluckt; **Proxy-Logs** enthalten die Adresse → Hinweis in [../betrieb/reverse-proxy.md](../betrieb/reverse-proxy.md#öffentliche-teilen-links-s) | — (Betrieb) |

**Offene Grenzen:** Wer in ein geteiltes Topic schreiben darf — auch ein
KI-Assistent mit Schreib-Key —, stellt damit Inhalte öffentlich; beim
Anlegen, Bearbeiten und Wiederherstellen steht ein Hinweis, gefragt wird
bewusst nicht. Der Hinweis gilt für den Stand beim Laden der Seite: Wird das
Topic geteilt, während ein Editor offen ist, erscheint er erst nach dem
Neuladen. Name und Beschreibung des Topics selbst (auch sie zeigt der Link)
ändert man ohne diesen Hinweis; dort steht das Etikett am Topic. Wer einen Datenbankauszug (oder eine Sicherung) **und**
`AUTH_SECRET` hat, kann die Adressen aller aktiven Links entschlüsseln — bis
zum 15.12.2026 war das ausgeschlossen. Beides deshalb getrennt aufbewahren
([../betrieb/sicherung.md](../betrieb/sicherung.md)); im Ernstfall Links
widerrufen oder den Schalter ausschalten. Der Ersteller sieht seine
Adressen in jeder seiner Web-Sitzungen, also auch auf einem fremden oder
geteilten Rechner, auf dem er angemeldet ist. Das Token steht in der Adresse
und damit im Browserverlauf der Abrufenden, in Zugriffslogs vorgeschalteter Proxys und
überall, wo die Adresse weitergegeben wird. Wer den Link hat, kann den Inhalt
kopieren — Widerrufen holt nichts zurück. Die Ratenbegrenzung lebt im
Speicher des Server-Prozesses (nach einem Neustart leer).

## Oberfläche

- **Kopf der Detailseite** (Notiz, Link, Datei, Grafik): `publicShareHeader`
  (`lib/shares/service.ts`) liefert Abzeichen, Zahl offener Links für die
  Rückfrage beim Verschieben (nur mit Bearbeitungsrecht) und den Hinweis
  „ausgeschaltet“ in einem Aufruf; die Seite lädt ihn gleichzeitig mit
  Indexstand und Verschiebe-Zielen.
- **Topic:** Eintrag „Öffentlich teilen“ am Ende der Gruppe „Einstellungen“ der
  Abschnittsleiste (`placeSections`, nur wer teilen oder Links verwalten darf),
  Etikett neben dem Namen. Auf Detailseiten im Topic steht statt dessen am
  Inhalt „Topic öffentlich geteilt“ (`ShareBadge.viaTopic`; bei Archiviertem
  nicht) — so auch in der Ansicht `/notizen` ohne Topic-Kopf.
- **Hinweis „wird damit öffentlich“** (`INTO_PUBLIC_TOPIC_TEXT`, Ziele aus
  `publiclySharedTopicIds` — nur Links, die jetzt etwas zeigen): Rückfrage des
  Verschiebens (`moveConfirmText`), Folge `public-topic` des
  Sammel-Verschiebens, `move_item`/`move_items` per MCP. Nicht bei Repos und
  nicht beim bloßen Ordnerwechsel.
- **Hinweis beim Anlegen, Bearbeiten und Wiederherstellen:** ein Wortlaut
  (`lib/shares/public-topic-text.ts`: einer, mehrere, Bearbeiten), ein Baustein
  (`PublicTopicNotice`; auf Serverseiten mit bekanntem Topic
  `PublicTopicNoticeAt`), dieselbe Erkennung `publiclySharedTopicIds`. Er sagt
  nur, was das Etikett dort allen Lesern zeigt.
  - *Ort steht fest:* neue Notiz (über dem Titel, auch im Vollbild), „+ Link“,
    „+ Grafik“, „+ Aufgabe“, Ablagefläche der Dateien (nicht im Ordner
    „Notizen-Anhänge“: Lose Anhänge zeigt der Link nicht), „Als Notiz
    übernehmen“ an Transkripten, „Wiederherstellen“ am archivierten Eintrag und
    in der Leiste der Archiv-Ansicht, Seite „Gesichert“ nach dem Teilen vom
    Handy.
  - *Ort wird gewählt:* die Ortswahl zeigt ihn selbst (`PickerTopic.shared` aus
    `loadWritableChoices`, `publicNotice`): Teilen vom Handy, Posteingang,
    Transfer, Einstellung „Schnelleingang“. Schnellnotiz und „+ Aufgabe“ unter
    „Aufgaben“ setzen ihn über den Knopf, die Schnellnotiz so auch bei festem
    Eingang.
  - *Ohne JavaScript* folgt der Hinweis der Auswahl nicht (er gilt nur dem
    vorbelegten Ort). Deshalb trägt das geteilte Topic in der nativen
    Auswahlliste selbst den Zusatz „(öffentlich geteilt)“ (`markPublic`,
    `markPublicTargets` in `lib/places/picker.ts`) — auch beim Verschieben, wo
    ohne JavaScript die Rückfrage entfällt (nicht bei Repos). Mit JavaScript
    ersetzt die Ortswahl diese Liste.
  - *Bearbeiten* (eigener Satz `PUBLIC_TOPIC_TEXT_EDIT`, Prop `edit`): Editor
    einer Notiz und beide Grafik-Editoren (auch im Vollbild), „Bearbeiten“ an
    einem Link, „Neue Version“ und „Umbenennen“ einer Datei, „Bearbeiten“ auf
    der Karte einer Grafik, ältere Version einer Notiz oder Grafik mit
    „Wiederherstellen“, „Neue Mails zur Notiz hinzufügen“ im Posteingang
    (`appendIsPublic`: nur wer die Notiz bearbeiten darf, sonst verriete er
    etwas über einen fremden Ort). „+ Eintrag“ unter einer Aufgabenliste zeigt
    den Satz vom Anlegen, aber erst beim Tippen. Detailseiten nehmen
    `ShareBadge.viaTopic`, dieselbe Aussage wie das Etikett.
  - *Dateien im Ordner „Notizen-Anhänge“:* nur, wenn eine nicht archivierte
    Notiz des Topics sie einbindet (`publicTopicOfFile`) — sonst zeigt der Link
    sie nicht.
  - *Bewusst nicht:* Repos, Kästchen zum Abhaken, Vorschläge mit einem Klick
    (Titel eines Links, erkanntes Datum), Stichworte und Anmerkungen (nicht
    öffentlich), Kopie aus einem Bearbeitungskonflikt (der Hinweis steht schon
    am Editor).
  - *MCP:* `mcp/tools/public-topic.ts`, siehe [mcp.md](mcp.md).
- Menü **„Mehr“** von Notiz, Link, Datei und Grafik: Abschnitt „Öffentlich
  teilen“ → Seite `/oeffentlich-teilen/<notiz|link|datei|grafik|topic>/<id>` mit deutlichem Hinweis,
  Gültigkeit, Passwort; danach die Adresse mit „Kopieren“, (wo der Browser
  es kann) „Teilen …“ und „QR-Code“ samt Hinweis, dass sie unter
  „Freigaben“ bleibt; darunter die aktiven Links mit Widerrufen. Nach dem
  Anlegen klappt das Formular ein („Weiteren Link anlegen“ öffnet es
  frisch), die neue Adresse steht einmal hervorgehoben (`ShareAddress
  primary`). Die Liste darunter zeigt bei genau diesem Link nur „Gerade
  angelegt — die Adresse steht oben.“ (`CreatedShareProvider` in
  `components/shares/created-share.tsx` umschließt Formular und Liste;
  ohne ihn — Freigaben, Mitglieder — unverändert). Das Formular meldet die
  neue Adresse aus der Server-Action heraus, noch bevor Ergebnis und frische
  Liste dargestellt werden — die Liste zeigt sie also auch nicht für einen
  Augenblick (ein Effekt nach dem Rendern kam früher zu spät).
- **Gemeinsame Komponente** `components/shares/share-address.tsx`
  (`ShareAddress`, `ShareAddressMissing`) für das Anlegen und alle Listen:
  Adresse, „Kopieren“, „Teilen …“, „QR-Code“ (Knopf mit `aria-expanded`,
  klappt auf). Der QR-Code entsteht erst beim Aufklappen im Browser mit dem
  vorhandenen Paket `qrcode` (`lib/shares/qr.ts`: Fehlerkorrektur M,
  Ruhezone 4 Module, Schwarz auf Weiß auch im Dunkelmodus) — kein fremder
  Dienst, CSP unverändert (`img-src data:`). Download als PNG (640 px) und
  SVG; der Dateiname enthält den Titel, nie das Token.
- **Ausgeschaltet:** Admins (`canAdministrate`, Prüfung in
  `showPublicSharingOffHint`, `lib/shares/settings.ts`) sehen an Notiz, Link,
  Datei und Grafik, die sie bearbeiten dürfen, an derselben Stelle im Menü „Mehr“ den
  dezenten Hinweis „Öffentlich teilen ist ausgeschaltet“ mit Link auf
  `/verwaltung#oeffentliche-links` (Anker am Abschnitt der Administration),
  denn sonst fände man die Einstellung nicht. Alle anderen sehen weiterhin
  nichts. Reine Anzeige, keine eigene Rechtelogik.
- Etikett **„Öffentlich geteilt · bis …“** unter dem Titel (für Leser;
  für Berechtigte ein Link auf die Teilen-Seite).
- **Freigaben** (`/freigaben`, Hauptmenüpunkt, nur eingeschaltet — sonst
  unsichtbar und 404): eigene aktive Links mit Inhalt, Ort, Ablauf, Passwort
  ja/nein, letztem Abruf, Abrufen, Adresse mit QR-Code (bzw. Hinweis, wenn
  nicht gespeichert oder nicht lesbar), „Ruht“ deutlich markiert,
  Widerrufen. Die alte Adresse `/einstellungen/geteilte-links` leitet dorthin
  um (ausgeschaltet 404); im Schnellwechsler führen die alten Suchwörter
  („Geteilte Links“, „teilen“, „Freigabe“ …) zu „Freigaben“.
- **Mitglieder-Seite** von Projekt bzw. Topic: aktive Links dieses Orts für
  Verwalter — die Adresse nur bei eigenen Links.
- **Administration:** Schalter mit Erläuterung (`components/ui/guide.tsx`).

## Datenmodell

`PublicShare` (`kind` `NOTE|BOOKMARK|FILE|DIAGRAM|TOPIC`, `noteId`/
`bookmarkId`/`fileId`/`diagramId` mit Kaskade und CHECK „genau eins, passend
zur Art“ — bei `TOPIC` keins, dort ist `topicId` Pflicht und selbst das Ziel;
`projectId`/`topicId` = Ort beim Anlegen, `tokenHash`
eindeutig, `passwordHash`, `expiresAt`, `createdById` mit Kaskade,
`tokenSealed` (verschlüsselt, nullable), `createdAt`, `revokedAt`, `endReason`,
`lastAccessAt`, `accessCount`). Migrationen `20261222100000_teilen_links` und
`20261231200000_teilen_adressen` (neue Spalte), `20270113100000_teilen_arten`
(Enum-Werte) und `20270113110000_teilen_ziele` (Spalten, weiter gefasster
CHECK), rein ergänzend. Arten, Adress-Segmente und Spalten stehen in
`lib/shares/kinds.ts`. Schalter:
InstanceSetting `publicShares.enabled`.

Audit-Aktionen: `share.create` (Art, Ziel, Ablauf, Passwort ja/nein),
`share.revoke`, `share.end` (Grund), `settings.public_shares`.

## Abhängigkeiten

`lib/access` (Regel 8), `lib/crypto/secret-box.ts`, Paket `qrcode`, `lib/content/reference-parse.ts`/`references.ts`
(Verweise), `lib/content/storage.ts` (Auslieferung), `lib/rate-limit.ts`,
`lib/client-ip.ts`, `components/content/markdown.tsx`, `pdf-viewer.tsx`,
`components/diagrams/` (Mermaid, Excalidraw-Export). Eingehängt in
`moveNote`/`deleteNote`, `moveBookmark`/`deleteBookmark`,
`moveFile`/`deleteFile`, `moveDiagram`/`deleteDiagram`, `deleteTopic`,
`setProjectPrivacy`, `setUserBlocked`, `maintenance.cleanup`. MCP: kein
Werkzeug zum Teilen; die Schreib- und Verschiebe-Werkzeuge nennen ein
öffentliches Topic (`publicTopic`).

## Tests

`tests/shares/shares.test.ts` (Token, Passwort, Cookie, Gültigkeit,
Adressen, Rückfrage, Regel 8 samt „Adresse sehen“, Inhalt des QR-Codes),
`tests/db/public-shares.db.test.ts` (Hash und Verschlüsselung, Adresse nur
für den Ersteller und sie öffnet den Link, leere und unlesbare Spalte,
Löschen der Adresse bei jedem Ende und beim Aufräumen, Rechte, identisches „missing“, Abgrasen, Passwort samt Route und Grenzen (auch gleichzeitige Fehlversuche),
Dateien, HTML ohne Interna, gespeicherter Link ohne Seitentext,
Lebenszyklus, Listen/Etikett/Widerruf, Aufräumen),
`tests/db/public-topic-shares.db.test.ts` (Datei, Grafik, Topic: aktueller
Inhalt, Negativfälle außerhalb/archiviert/Repo/abgelaufen/Passwort, Anhänge,
Verweise, HTML ohne Interna, Hinweise beim Verschieben samt MCP),
`tests/db/public-topic-notice.db.test.ts` (Hinweis beim Anlegen, Bearbeiten und
Wiederherstellen: Ortswahl, Baustein, alle Schreibwerkzeuge auch ohne Änderung,
Notiz-Anhänge, Posteingang, `list_projects`;
ohne Hinweis bei abgelaufen, widerrufen, ruhend, ausgeschaltet, anderem Topic,
Projekt-Ebene), `tests/misc/place-picker.test.ts` (auch die Kennzeichnung ohne
JavaScript),
`tests/db/shares-batch.db.test.ts` (Sammelprüfungen ergeben je Zeile
dasselbe wie die Einzelprüfung), `tests/misc/legal.test.ts`,
`tests/misc/preferences.test.ts` (Menüpunkt „Freigaben“ mit/ohne Schalter,
Handy-Leiste, Schnellwechsler), `e2e/teilen-link.spec.ts` und
`e2e/teilen-topic.spec.ts` (`@pflicht`). HTML-Vorschau:
`tests/db/html-preview.db.test.ts`, `e2e/html-vorschau.spec.ts`.
