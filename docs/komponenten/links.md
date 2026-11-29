# Links

**Zweck:** Adressen von Webseiten sammeln und wiederfinden — als eigene
Inhaltsart neben den Notizen, am Projekt oder an einem Topic (Issue #37).
In der Oberfläche heißen sie immer **„Links“**, im Code **Bookmark**
(Modell, Tabelle, Ordner `lib/bookmarks/`, Quellart `BOOKMARK`): `Link`
kollidierte mit `next/link` und den Adress-Helfern in `lib/content/links.ts`.
Die Zielseiten werden **heute nie abgerufen**; das Auswerten ist ein späterer
Schritt (unten), für den Modell und Andockstelle vorbereitet sind.

**Seiten** (Projekt- und Topic-Ebene gleich, Bausteine in
`components/bookmarks/`, Routen nur dünne Hüllen):
- `…/links[?q=]` — Reiter **Links** direkt nach „Notizen“. Oben das
  **Schnellfeld** (`quick-add.tsx`, nur mit EDITOR): Adresse genügt
  (`inputmode="url"`, Text-Eingabe statt `type="url"`, damit
  `example.org/x` ohne Schema durchgeht), Titel und Beschreibung aufklappbar.
  Ist die Adresse am Ort schon gespeichert, erscheint ein Hinweis mit Link
  zum vorhandenen Eintrag und **Trotzdem anlegen**. Darunter ein Filter
  (GET, Titel/Beschreibung/Adresse, ohne JavaScript) und die Liste: Titel als
  externer Link, Host sichtbar daneben, Beschreibung gekürzt, wer/wann,
  Indexstatus, **Details**. Leerer Zustand mit Hinweis. `LiveRefresh` auf
  `bookmark.*` am Ort, `AutoRefresh`, solange etwas indexiert wird.
- `…/links/<id>[?hinweis=schon]` — Detailseite: **Öffnen ↗**, Host, volle
  Adresse, Beschreibung (Zeilenumbrüche bleiben), Indexstatus mit „Neu
  indexieren“, **Bearbeiten** (Adresse, Titel — leer = aus der Adresse —,
  Beschreibung; `baseVersion` als verstecktes Feld), **Verschieben**,
  **Link löschen**. `hinweis=schon` (nur dieser feste Wert) zeigt „war hier
  schon gespeichert“ (Teilen-Ziel). Ein Link an einem anderen Ort als der
  Adresse → 404.
- Kontexthilfe: `HelpLink to="links"` → `/hilfe/notizen#links-sammeln`.

**Darstellung und Sicherheit:** Externe Adressen öffnen mit
`target="_blank" rel="noopener noreferrer"`; der Host steht immer sichtbar
daneben. Titel und Beschreibung sind **schlichter Text** (kein Markdown) und
werden als Textknoten gesetzt, nie als HTML. Kein Favicon, kein
Vorschaubild, kein Titel-Abruf — weder Server noch Browser laden etwas von
der Zielseite (Datenschutz, SSRF, CSP bleibt unverändert). Treffflächen
44 px und Eingaben 16 px über die globalen Regeln (`.input`, `.btn`) bzw.
`min-h-11` an Links; die Reiterleiste bleibt wischbar.

**Adressen** (`lib/bookmarks/url.ts`, rein, auch im Browser):
- `normalizeBookmarkUrl`: nur `http:`/`https:`; ohne Schema wird
  `https://` ergänzt, wenn der Text wie Host + Pfad aussieht; keine
  Zugangsdaten (`user:pass@`), keine Leer- oder Steuerzeichen, höchstens
  2048 Zeichen (vor und nach dem Normalisieren). Normalisiert über den
  WHATWG-Parser (Schema/Host klein, IDN als Punycode, Standard-Port weg),
  **Fragment bleibt**. `javascript:`, `data:`, `file:`, `ftp:`, `mailto:`,
  `blob:` … werden abgelehnt.
- Interne Hosts (Intranet, `localhost` mit Schema) sind als Lesezeichen
  erlaubt — die App greift nie darauf zu. Ein späterer Abruf muss selbst
  prüfen (unten).
- `titleFromUrl` (Host ohne `www.` + dekodierter Pfad, ohne
  abschließenden `/`, höchstens 200 Zeichen), `bookmarkHost`,
  `singleUrlIn(text)` (Text ist genau eine `http(s)://`-Adresse — für
  Schnellnotiz und Teilen-Ziel).

**Dienste** (`lib/bookmarks/service.ts`, alle mit `Actor`, Rechte über
`lib/access`, zod, AuditLog und Ereignis in derselben Transaktion, danach
`requestIndex`):

| Funktion | Recht | Hinweis |
|---|---|---|
| `listBookmarks(actor, { projectId, topicId? }, { query?, limit? })` | VIEWER | neueste Änderung zuerst; `query` filtert Titel/Beschreibung/Adresse (ohne Groß-/Kleinschreibung); höchstens 500 |
| `getBookmark(actor, id)` | VIEWER | inkl. `role`, `canEdit`, Autoren |
| `createBookmark(actor, { projectId, topicId?, url, title?, description?, allowDuplicate? })` | EDITOR | gleiche normalisierte Adresse am selben Ort → `DuplicateBookmarkError` (`ConflictError` mit `existing: { id, title }`), außer `allowDuplicate` |
| `updateBookmark(actor, id, { url?, title?, description?, baseVersion? })` | EDITOR | `{ bookmark, changed }`; `baseVersion` veraltet → `ConflictError`; neue Adresse verwirft die (künftigen) Abruf-Felder |
| `moveBookmark(actor, id, { topicId })` | EDITOR alt + neu | nur innerhalb des Projekts; Chunks wechseln sofort mit (`moveIndex`) |
| `deleteBookmark(actor, id)` | EDITOR | samt Chunks und Indexstatus (`removeIndex`) |

Dazu in `lib/overview/service.ts` `createQuickBookmark(actor, { target, url,
title? })` (Ziel-Format der Schnellnotiz) und in `lib/share/service.ts`
`shareUrl(meta)` / `shareToBookmark(…)`. Server Actions:
`app/(app)/projekte/bookmark-actions.ts`.

Audit-Aktionen: `bookmark.create`, `bookmark.update` (mit `fromUrl`/`toUrl`
bei neuer Adresse), `bookmark.move`, `bookmark.delete`. Echtzeit-Ereignisse
(`lib/bookmarks/events.ts`, nur Id und Ort): `bookmark.created`,
`bookmark.updated`, `bookmark.moved` (alter und neuer Ort),
`bookmark.deleted`; `LiveRefresh` kennt das Feld `bookmarkId`.

**Regeln:** Titel höchstens 200 Zeichen (leer = aus der Adresse),
Beschreibung höchstens 2000 Zeichen (Zeilenenden → `\n`, getrimmt). Keine
Versionstabelle: `version` zählt bei jeder inhaltlichen Änderung hoch, nur
damit `baseVersion` Konflikte erkennt; der Verlauf steht im AuditLog.
Doppelte Adressen sind nicht verboten, werden beim Anlegen aber erkannt.
Löschen ist Inhaltsbearbeitung (EDITOR).

**Suche** (`lib/bookmarks/source.ts`, Quellart `BOOKMARK` in
`BUILTIN_SOURCES`): indexiert werden Titel, Host, Adresse und
Beschreibung (`bookmarkIndexText`), nicht die Zielseite. Treffer verlinken
auf `…/links/<id>` in der App. Filter „Links“ auf `/suche`, MCP-Typ `link`.

**Einbindung:**
- Übersicht: „Zuletzt geändert“ enthält Links (Art „Link“, „gespeichert“ /
  „geändert“, Link auf den Eintrag). Die **Schnellnotiz** zeigt bei einem
  Text, der genau eine Adresse ist, zusätzlich **Als Link speichern**
  (`as=link`); eine schon gespeicherte Adresse meldet sie mit „Vorhandenen
  öffnen“.
- Teilen-Ziel `/teilen/<id>`: Ist im Geteilten eine Adresse (Feld `url`,
  Text, der nur eine Adresse ist, oder Text mit genau einer Adresse darin —
  `embeddedUrlIn`, so teilen z. B. Shop-Apps) und keine Datei, erscheint
  **Als Link speichern** als erste Möglichkeit, mit Zielauswahl und Titel
  aus dem geteilten Titel; der Text ohne die Adresse wird die Beschreibung. Eine dort
  schon gespeicherte Adresse wird nicht doppelt angelegt; es geht auf den
  vorhandenen Eintrag (`?hinweis=schon`). Das Geteilte ist danach entfernt.
- MCP: Gruppe `links` (`mcp/tools/links.ts`), siehe [mcp.md](mcp.md).
- Notiz-Editor: „Link aus der Sammlung einfügen“ gibt es noch nicht.

**Datenmodell:** `Bookmark` (`projectId`, `topicId?` mit Kaskaden wie bei
Notizen, `url`, `title`, `description`, `version`, `createdById`,
`updatedById`, Zeitstempel; Indizes auf Ort, `updatedAt` und
`(projectId, url)` für die Doppel-Erkennung), Enum `BookmarkFetchState`,
neuer Wert `BOOKMARK` in `ChunkSourceType` — Migration
`20261202100000_bookmark` (rein ergänzend; `ALTER TYPE … ADD VALUE` ist in
der Transaktion erlaubt, weil die Migration den Wert nicht benutzt).

## Später: Ziele auswerten

Wunsch des Eigentümers: die Zielseiten abrufen, auswerten und in den Index
packen. **Heute nicht gebaut.** Vorbereitet sind die Felder und genau eine
Andockstelle; der spätere Schritt braucht keinen Umbau des Modells.

**Vorbereitete Felder** (alle optional bzw. mit Standard, heute ungenutzt):

| Feld | Bedeutung |
|---|---|
| `fetchEnabled` (Standard `false`) | Opt-in je Link — nur dann darf abgerufen werden |
| `fetchState` (`NEVER` \| `PENDING` \| `FETCHED` \| `FAILED` \| `BLOCKED`) | Zustand; heute immer `NEVER` |
| `fetchedAt` | letzter Abrufversuch |
| `fetchError` | kurzer Grund bei `FAILED`/`BLOCKED`, ohne Geheimnisse, gekürzt |
| `finalUrl` | Adresse nach erlaubten Weiterleitungen |
| `contentType` | MIME-Typ der Antwort |
| `contentTitle` | Titel der Zielseite (getrennt vom eigenen Titel) |
| `contentText` | ausgezogener, begrenzter Text — Quelle für den Index |

Ändert sich die Adresse, setzt `updateBookmark` diese Felder schon heute
zurück (`NEVER`, Rest leer), damit nie Inhalt einer alten Adresse bleibt.

**Andockstelle:** `lib/bookmarks/fetch.ts` deklariert den Job-Typ
`bookmark.fetch` (`{ bookmarkId }`) — ohne Handler und ohne Aufrufer.

**Entwurf:**
1. **Opt-in:** je Link (`fetchEnabled`) und/oder je Projekt (neue
   Einstellung, z. B. in `InstanceSetting` oder am Projekt). Ohne Opt-in
   nie abrufen. Anlegen/Ändern stellt nach dem COMMIT den Job ein
   (dedupliziert je Link, `fetchState = PENDING`).
2. **Worker-Handler** `worker/handlers/bookmarks.ts` mit SSRF-Schutz wie
   beim Git-Spiegel (`lib/git/mirror-url.ts`): nur öffentliche Adressen
   (`resolvePublicAddresses` — jede aufgelöste IP prüfen), die geprüften
   IPs für die Verbindung **festnageln** (eigener `lookup` für den
   HTTP-Agenten, kein zweites DNS), Weiterleitungen nur einzeln und jeweils
   neu geprüft (höchstens wenige, nie ins interne Netz), Zeitlimit
   (z. B. 10 s) und Größenlimit (z. B. 2 MB, Abbruch beim Lesen), nur
   `text/html`, `text/plain`, `application/pdf`; `robots.txt` beachten,
   Rate-Limit je Host, eigener, ehrlicher User-Agent ohne Nutzerdaten, keine
   Cookies.
3. **Auswerten:** HTML → Text (Titel, Hauptinhalt, ohne Skripte), PDF über
   die vorhandene Extraktion (`lib/rag/extract.ts`); Ergebnis in die Felder
   oben, `BLOCKED` mit Grund bei verbotener Adresse, Typ oder robots.
4. **Index:** danach `requestIndex("BOOKMARK", id)`; `bookmarkIndexText`
   nimmt `contentText` (begrenzt) hinzu. Oberfläche: Zustand und
   „Erneut abrufen“ auf der Detailseite, Opt-in-Schalter.
5. **Doku/Betrieb:** Variablen (Limits, Abschalter) in `stack.env.example`,
   Hinweis zum ausgehenden Netz in `docs/betrieb/`.

**Tests:** `tests/misc/bookmark-url.test.ts` (Normalisieren, ohne Schema,
gefährliche Schemata, Zugangsdaten, Steuerzeichen, Länge, Titel, „nur eine
Adresse“), `tests/db/bookmarks.db.test.ts` (Anlegen mit Audit und Index-Job,
Doppel-Erkennung je Ort, Rechte VIEWER / Topic-Rolle NONE / Fremde,
API-Key READ/WRITE mit Kanal `API_KEY`, Ändern mit `baseVersion`, Filter,
Verschieben samt Chunks, Löschen samt Index, Suche mit Rechte- und
Quellartfilter, Übersicht, Schnellnotiz-Ziel), `tests/db/mcp.db.test.ts`
(Werkzeuge der Gruppe, Doppel, Konflikt, Suche mit Typ `link`),
`e2e/links.spec.ts` (Schnellfeld, Doppel-Hinweis, Bearbeiten, Verschieben,
Löschen, Filter, Übersicht und Suche, zweiter Nutzer ohne Recht, Schnellnotiz
„Als Link speichern“, Teilen-Ziel; Mobilprofil: Reiter erreichbar, kein
waagerechtes Scrollen, Treffflächen).
