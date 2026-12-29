# Links

**Zweck:** Adressen von Webseiten sammeln und wiederfinden — als eigene
Inhaltsart neben den Notizen, am Projekt oder an einem Topic (Issue #37).
In der Oberfläche heißen sie immer **„Links“**, im Code **Bookmark**
(Modell, Tabelle, Ordner `lib/bookmarks/`, Quellart `BOOKMARK`): `Link`
kollidierte mit `next/link` und den Adress-Helfern in `lib/content/links.ts`.
Hat ein Admin es eingeschaltet, ruft der Worker die **Zielseiten** ab und
nimmt ihren Text in die Suche auf (Issue #52, Abschnitt
[Zielseiten abrufen](#zielseiten-abrufen)); sonst greift die App nie auf
die Ziele zu.

**Seiten** (Projekt- und Topic-Ebene gleich, Bausteine in
`components/bookmarks/`, Routen nur dünne Hüllen):
- `…/links[?q=][&seite=N]` — Reiter **Links** direkt nach „Notizen“. Oben das
  **Schnellfeld** (`quick-add.tsx`, nur mit EDITOR), eingeklappt hinter
  „+ Link“ (`components/create-disclosure.tsx`; offen, solange die Liste
  ohne Filter leer ist und auch in Topics nichts liegt): Adresse genügt
  (`inputmode="url"`, Text-Eingabe statt `type="url"`, damit
  `example.org/x` ohne Schema durchgeht), Titel und Beschreibung aufklappbar.
  Ist die Adresse am Ort schon gespeichert, erscheint ein Hinweis mit Link
  zum vorhandenen Eintrag und **Trotzdem anlegen**. Darunter — nur mit Links oder gesetztem Filter — ein Filter
  (GET, Titel/Beschreibung/Adresse, ohne JavaScript) und die Liste: Titel als
  externer Link, Host sichtbar daneben, Beschreibung gekürzt, wer/wann,
  Indexstatus, dezenter Abrufhinweis („Seite abgerufen“, „wird abgerufen“,
  „Abruf fehlgeschlagen“ …; `FetchBadge`), **Details**. Leerer Zustand mit
  Hinweis. 100 je Seite, der Filter gilt über alle Seiten
  ([Listen blättern](oberflaeche.md#listen-blättern)). Mit Bearbeitungsrecht „Auswählen“ über der Liste — mehrere
  Links auf einmal verschieben ([oberflaeche.md](oberflaeche.md#auswahlmodus)).
  Am Eingang: „neu“ hinter dem Host, „Neu (n) | Alle“ (`?eingang=neu`,
  bleibt beim Filtern), „Als gesichtet markieren“ im Auswahlmodus und unter
  „Mehr“ der Detailseite ([schnelleingang.md](schnelleingang.md#eingang-durchsehen)). `LiveRefresh` auf `bookmark.*` am Ort, `AutoRefresh`, solange
  etwas indexiert oder abgerufen wird.
- `…/links/<id>[?hinweis=schon]` — Detailseite: **Öffnen ↗**, Host, volle
  Adresse, Beschreibung (Zeilenumbrüche bleiben), Abschnitt **Zielseite**
  (`fetch-panel.tsx`, siehe unten), **Bearbeiten** (Adresse, Titel — leer
  = automatisch, mit Hinweis, wenn der jetzige automatisch vergeben ist —,
  Beschreibung; `baseVersion` als verstecktes Feld). Unter dem Titel steht
  bei nichtssagendem Titel ein **Titelvorschlag** mit **Übernehmen** (nur
  EDITOR, siehe [Titelwahl](#titelwahl)).
  Indexstatus mit „Neu indexieren“, **Verschieben** und **Link löschen**
  stehen im Menü **Mehr** oben rechts (wie bei Notizen, `more-menu.tsx`).
  Am Handy wandern die Zeile „gespeichert … von …“ und das Rollen-Etikett
  dorthin (Abschnitt „Details“), wie bei Notizen
  ([notizen.md](notizen.md)).
  Verschieben geht auch in ein anderes Projekt (`moveBookmark` mit
  `projectId`, [projekte-topics.md](projekte-topics.md#verschieben));
  abgerufener Seitentext steht in der Zeile und wandert mit, dieselbe
  Adresse am Ziel ist erlaubt.
  `hinweis=schon` bzw. `hinweis=link` (nur diese festen Werte) zeigt „war
  hier schon gespeichert“ bzw. „Als Link gespeichert“ (Teilen-Ziel). Ein Link an einem anderen Ort als der Adresse → 404.
- Kontexthilfe: `HelpLink to="links"` → `/hilfe/notizen#links-sammeln`.
- **Öffentlich teilen** (nur bei eingeschalteter Funktion): wie bei Notizen
  im Menü „Mehr“ → `/oeffentlich-teilen/link/<id>`, Etikett unter dem Stand.
  Die öffentliche Seite zeigt nur Titel, Adresse (ohne Referrer) und
  Beschreibung — **keinen** abgerufenen Seitentext: Er ist fremder Inhalt,
  den der Ersteller nicht geprüft hat ([teilen-links.md](teilen-links.md)).

**Darstellung und Sicherheit:** Externe Adressen öffnen mit
`target="_blank" rel="noopener noreferrer"`; der Host steht immer sichtbar
daneben. Titel und Beschreibung sind **schlichter Text** (kein Markdown) und
werden als Textknoten gesetzt, nie als HTML. Kein Favicon, kein
Vorschaubild — der **Browser** lädt nie etwas von der Zielseite (CSP bleibt
unverändert). Abgerufener Seitentext ist fremder Inhalt und erscheint nur
als Text in einem `<pre>`. Treffflächen 44 px und Eingaben 16 px über die
globalen Regeln (`.input`, `.btn`) bzw. `min-h-11` an Links; die
Reiterleiste bleibt wischbar.

**Adressen** (`lib/bookmarks/url.ts`, rein, auch im Browser):
- `normalizeBookmarkUrl`: nur `http:`/`https:`; ohne Schema wird
  `https://` ergänzt, wenn der Text wie Host + Pfad aussieht; keine
  Zugangsdaten (`user:pass@`), keine Leer- oder Steuerzeichen, höchstens
  2048 Zeichen (vor und nach dem Normalisieren). Normalisiert über den
  WHATWG-Parser (Schema/Host klein, IDN als Punycode, Standard-Port weg),
  **Fragment bleibt**. `javascript:`, `data:`, `file:`, `ftp:`, `mailto:`,
  `blob:` … werden abgelehnt.
- Interne Hosts (Intranet, `localhost` mit Schema) sind als **Lesezeichen**
  erlaubt. Der Abruf prüft jede Adresse selbst und ruft sie nicht ab
  (Zustand „blockiert“).
- `titleFromUrl` (Host ohne `www.` + dekodierter Pfad, ohne
  abschließenden `/`, höchstens 200 Zeichen — der **alte** automatische
  Titel; heute nur noch, um Bestand als automatisch zu erkennen),
  `bookmarkHost`,
  `singleUrlIn(text)` (Text ist genau eine `http(s)://`-Adresse — für
  Schnellnotiz und Teilen-Ziel).

**Dienste** (`lib/bookmarks/service.ts`, alle mit `Actor`, Rechte über
`lib/access`, zod, AuditLog und Ereignis in derselben Transaktion, danach
`requestIndex`):

| Funktion | Recht | Hinweis |
|---|---|---|
| `pageBookmarks(actor, { projectId, topicId? }, { page?, query?, archived?, inbox? })` | VIEWER | eine Seite (`ListPage`), neueste Änderung zuerst; `query` filtert Titel/Beschreibung/Adresse (ohne Groß-/Kleinschreibung); mit `fetchState` |
| `listBookmarksAtPlaces(actor, { projectId, topicIds, skip, take }, { query? })` | VIEWER je Ort (`readableWhereAtPlaces`) | MCP `list_links`: eine Abfrage über mehrere Orte, `{ items, total }`, ohne Grenze je Ort |
| `getBookmark(actor, id)` | VIEWER | inkl. `role`, `canEdit`, Autoren und Abruf-Feldern |
| `createBookmark(actor, { projectId, topicId?, url, title?, description?, sharedTitle?, allowDuplicate? })` | EDITOR | gleiche normalisierte Adresse am selben Ort → `DuplicateBookmarkError` (`ConflictError` mit `existing: { id, title }`), außer `allowDuplicate`; ohne `title` automatische [Titelwahl](#titelwahl) (`sharedTitle` = Titel der teilenden App, nur Kandidat), `titleAuto`; reiht bei eingeschaltetem Abruf einen Abruf ein |
| `updateBookmark(actor, id, { url?, title?, description?, baseVersion? })` | EDITOR | `{ bookmark, changed }`; `baseVersion` veraltet → `ConflictError`; `title: ""` = automatisch wählen, geänderter Titel = eigener (`titleAuto` aus), unverändert mitgeschickter Titel lässt das Merkmal stehen; neue Adresse verwirft die Abruf-Felder, wählt einen automatischen Titel neu und reiht (falls eingeschaltet) neu ein |
| `suggestedBookmarkTitle(b)` | — (rein) | Vorschlag für nichtssagende Titel oder null |
| `moveBookmark(actor, id, { topicId })` | EDITOR alt + neu | nur innerhalb des Projekts; Chunks wechseln sofort mit (`moveIndex`) |
| `deleteBookmark(actor, id)` | EDITOR | samt Chunks und Indexstatus (`removeIndex`) |
| `refetchBookmark(actor, id)` (`lib/bookmarks/fetch.ts`) | EDITOR | „Neu abrufen“; nur bei eingeschaltetem Abruf, sonst `ValidationError` |
| `setBookmarkFetch(actor, enabled)` (`lib/bookmarks/fetch.ts`) | Admin, nur Web-Sitzung | Schalter; Einschalten reiht den Bestand ein |

Dazu in `lib/overview/service.ts` `createQuickBookmark(actor, { target, url,
title?, description?, sharedTitle? })` (Ziel-Format der Schnellnotiz) und in
`lib/share/service.ts` `shareUrl(meta)`, `isLinkShare(meta)`,
`shareLinkTitleSuggestion(meta)`, `shareToPlace(…, { as? })` /
`shareToBookmark(…)` (über `createBookmark`, also mit Abruf). Server Actions: `app/(app)/projekte/bookmark-actions.ts`
(inkl. `refetchBookmarkAction`), Schalter:
`app/(app)/verwaltung/link-fetch-actions.ts`.

Audit-Aktionen: `bookmark.create`, `bookmark.update` (mit `fromUrl`/`toUrl`
bei neuer Adresse), `bookmark.move`, `bookmark.delete`,
`bookmark.fetch_request` („Neu abrufen“, Kanal WEB oder API_KEY),
`bookmark.fetch` (Ergebnis eines Abrufs, Kanal SYSTEM: Zustand, Host,
Grund, ob Titel/Beschreibung gefüllt wurden), `settings.bookmark_fetch`
(Schalter). Echtzeit-Ereignisse (`lib/bookmarks/events.ts`, nur Id und
Ort): `bookmark.created`, `bookmark.updated`, `bookmark.moved` (alter und
neuer Ort), `bookmark.deleted`, `bookmark.fetched` (Abruf abgeschlossen);
`LiveRefresh` kennt das Feld `bookmarkId`.

**Regeln:** Titel höchstens 200 Zeichen (leer = automatisch, siehe
[Titelwahl](#titelwahl)),
Beschreibung höchstens 2000 Zeichen (Zeilenenden → `\n`, getrimmt). Keine
Versionstabelle: `version` zählt bei jeder inhaltlichen Änderung hoch, nur
damit `baseVersion` Konflikte erkennt; der Verlauf steht im AuditLog
(so weit dessen Frist `AUDIT_RETENTION_DAYS` reicht).
Doppelte Adressen sind nicht verboten, werden beim Anlegen aber erkannt.
Löschen ist Inhaltsbearbeitung (EDITOR).

**Suche** (`lib/bookmarks/source.ts`, Quellart `BOOKMARK` in
`BUILTIN_SOURCES`): indexiert werden Titel, Host, Adresse und
Beschreibung (`bookmarkIndexText`) und — falls abgerufen — Titel,
Beschreibung und Text der Zielseite in einem eigenen Abschnitt
`# Seiteninhalt` (`bookmarkIndexDocument`, Format Markdown). Zeilen, die wie
Überschriften oder Code-Zäune aussehen, werden vorher entschärft
(`neutralizeMarkdown`), damit weder eine Beschreibung noch eine fremde Seite
Abschnitte vortäuschen kann. Chunks aus der Seite tragen die Überschrift
„Seiteninhalt“: Die Suche zeigt sie als „Aus dem Text der abgerufenen
Zielseite“, MCP als „from the fetched target page“. Treffer verlinken auf
`…/links/<id>` in der App; Rechte wie immer über den Ort des Links. Filter
„Links“ auf `/suche`, MCP-Typ `link`. Als Stand des Index gilt der spätere
von `updatedAt` und `fetchedAt` (ein Abruf setzt `updatedAt` bewusst nicht).

**Einbindung:**
- Übersicht: „Zuletzt geändert“ enthält Links (Art „Link“, „gespeichert“ /
  „geändert“, Link auf den Eintrag). Die **Schnellnotiz** speichert einen
  Text, der genau eine Adresse ist, standardmäßig als Link (Hauptknopf
  **Als Link speichern**, daneben **Als Notiz anlegen**; Meldung „Als Link
  gespeichert: „…““); eine schon gespeicherte Adresse meldet sie mit
  „Vorhandenen öffnen“ ([uebersicht.md](uebersicht.md)).
- Teilen-Ziel `/teilen/<id>`: Ist im Geteilten eine Adresse (Feld `url`,
  Text, der nur eine Adresse ist, oder Text mit genau einer Adresse darin —
  `embeddedUrlIn`, so teilen z. B. Shop-Apps), keine Datei und höchstens
  kurzer Begleittext (`isLinkShare`), ist **Als Link speichern** der
  Hauptweg — auch „In ein Projekt“ ohne ausdrückliches „Als Notiz“ legt
  einen Link an. Titelfeld leer mit Vorschlag; der Text ohne die Adresse
  wird die Beschreibung. Eine dort schon gespeicherte Adresse wird nicht
  doppelt angelegt; es geht auf den vorhandenen Eintrag (`?hinweis=schon`).
  Das Geteilte ist danach entfernt. Einzelheiten in
  [mobil-pwa.md](mobil-pwa.md#teilen-an-digital-brain-web-share-target).
- Schnelleingang ([schnelleingang.md](schnelleingang.md)): Mit festem
  Eingang landet eine geteilte Adresse ohne Bestätigungsseite als Link dort
  (gleiche Titelwahl über `shareToPlace`); „Wofür?“ der Schnelleingabe wird
  die Beschreibung des Links.
- Transfer → „Übernehmen als Notiz“ (lib/drops) wandelt eine reine Adresse
  **nicht** in einen Link um (noch offen).
- MCP: Gruppe `links` (`mcp/tools/links.ts`), siehe [mcp.md](mcp.md).
- Notiz-Editor: „Link aus der Sammlung einfügen“ gibt es noch nicht.

**Stichworte** ([stichworte.md](stichworte.md)): Etiketten unter der
Beschreibung, mit Schreibrecht „+ Stichwort“; `#wort` in der Beschreibung
wird beim Anlegen und Ändern erkannt (`syncTextTags`); die Liste zeigt sie
dezent. Keine neue Version (nur Audit).

**Später wieder zeigen** ([wiedervorlage.md](wiedervorlage.md)): Abschnitt
im Menü „Mehr“ (Leserecht genügt), Etikett „Wieder ab …“ unter den
Stichworten, in der Liste klein „ab 1.3.“; persönlich, ändert den Link nicht.

**Datenmodell:** `Bookmark` (`projectId`, `topicId?` mit Kaskaden wie bei
Notizen, `url`, `title`, `titleAuto`, `description`, `version`, `createdById`,
`updatedById`, Zeitstempel; Indizes auf Ort, `updatedAt`, `(projectId,
url)` für die Doppel-Erkennung und `fetchState` für den Bestandsabruf),
Enum `BookmarkFetchState`, Wert `BOOKMARK` in `ChunkSourceType` —
Migrationen `20261202100000_bookmark` und `20261205100000_bookmark_fetch`
(rein ergänzend: Zustand `UNSUPPORTED`, Spalte `contentDescription`, Index;
`ALTER TYPE … ADD VALUE` ist in der Transaktion erlaubt, weil die Migration
den Wert nicht benutzt) und `20261231300000_link_titel_auto` (Spalte
`titleAuto`, Standard `false`; Bestand, dessen Titel genau dem früher
abgerufenen Seitentitel entspricht, wird als automatisch markiert — am
Titel selbst ändert die Migration nichts).

## Archiv

Links lassen sich einzeln archivieren wie Notizen (Regel 7b,
lib/content/archive.ts): nur lesbar (`requireBookmark` → `requireEntryRole`,
auch „Neu abrufen“, Transkript holen, Stichworte), nicht in `pageBookmarks`/
`listBookmarksAtPlaces` (Filter `archived`), „Archiv (n)“ unter der Liste
(`?archiv=1`), kein automatischer Abruf (`runBookmarkFetch` → `skipped`,
Nachzieh-Lauf ohne), keine neuen öffentlichen Links (bestehende laufen
weiter), in `links.json` `archived: true`, in `links.md` „· archiviert“.

## Ähnliches

Die Seite eines Links zeigt unter „Verwendet in“ den Abschnitt „Ähnliches“
(sehr ähnliche Einträge, nachgeladen; [aehnliches.md](aehnliches.md)).

## Titelwahl

**Zweck:** Vom Handy geteilte Links hießen „Reddit“, „TikTok - Make Your
Day“ oder wie ihre Adresse. Große Plattformen liefern unbekannten Abrufern
oft nur ihren Markennamen, teilende Apps schicken als Titel oft nur ihren
Namen. `lib/bookmarks/title.ts` (rein, ohne Netz, keine dienstspezifischen
Schnittstellen) wählt deshalb aus Kandidaten:

1. **Seitentitel** des Abrufs (`og:title` vor `<title>`, nur wenn der Abruf
   eingeschaltet war und geklappt hat),
2. **geteilter Titel** (`sharedTitle`; bei einem späteren Abruf der
   bisherige automatische Titel, sofern er nicht nur aus der Adresse
   stammt),
3. **Anfang des Texts** bzw. der Beschreibung (`textLead`: Adressen raus,
   erste Zeile mit mindestens drei Buchstaben, höchstens 90 Zeichen an einer
   Wortgrenze),
4. **lesbare Adresse** (`readableUrlTitle`): Host ohne `www.`/`m.`/`vm.` …,
   dann erster und letzter aussagekräftiger Pfadabschnitt mit „ · “;
   `-`/`_` → Leerzeichen, Prozentkodierung dekodiert, Kennungen (Ziffern,
   gemischte Kurzkennungen, UUID-Teile), Dateiendungen, Rauschen
   (`comments`, `s`, `video`, `watch` …) und **alle Abfrageparameter**
   (Tracking) fallen weg; `r/`, `u/` und `@konto` bleiben.

**Nichtssagend** (`isGenericTitle`) und übersprungen: leer, die Adresse
bzw. der Host selbst, der alte Titel aus der Adresse, bekannte Platzhalter
(Startseiten-Titel großer Plattformen, Cloudflare-/Fehler-/Anmeldeseiten,
Liste im Code) und — nur bei Adressen mit Pfad — ein Titel, der nur aus
dem Seitennamen besteht (`og:site_name` bzw. Marke aus dem Host, `bbc` aus
`bbc.co.uk`), ggf. mit kurzem Werbespruch dahinter (höchstens fünf Wörter,
keins davon im Pfad: „TikTok - Make Your Day“ ja, „GitHub - konto/repo:
…“ nein). Startseiten dürfen ihren Namen tragen.

**Seitenname als Vorsatz:** Kommt der Titel aus Kandidat 2 oder 3 und ist
ein lesbarer Seitenname bekannt (`og:site_name` oder der Markenteil eines
nichtssagenden Titels, z. B. „Reddit“ als Titel der teilenden App), steht
er davor („Reddit: …“), sofern er nicht schon vorkommt.

| Vorher | Nachher |
|---|---|
| Reddit-App teilt Titel „Reddit“ + Adresse `…/r/Kochen/comments/1abc2de/sauerteig_anfängerfragen/?share_id=…` | `reddit.com · r/Kochen · Sauerteig anfängerfragen` |
| Abruf liefert „Reddit - Dive into anything“, geteilt mit eigenem Beitragstitel | `Reddit: <Beitragstitel>` |
| TikTok-Kurzlink mit Text „Brot backen ohne Kneten #backen“, Seite „TikTok - Make Your Day“ | `TikTok: Brot backen ohne Kneten #backen` |
| Zeitungsartikel `…/wissenschaft/medizin/sauerteig-…-a-1f2e3d4c-…` ohne Abruf | `spiegel.de · Wissenschaft · Sauerteig …` |
| Abruf mit `og:title` | der `og:title` |

**Beschreibung gleich Titel:** Ist die Seite nicht abrufbar, wird oft der
Anfang des Texts zum Titel, und der Text bleibt Beschreibung — die Liste
zeigte denselben Satz zweimal. Liste, Detailseite und öffentliche Seite
blenden deshalb eine Beschreibung aus, die ohne Adressen in der
Vergleichsform nichts über den Titel hinaus enthält
(`descriptionRepeatsTitle`; ein gekürzter Titel mit längerem Text zeigt die
Beschreibung weiter). **Gespeichert bleibt sie bewusst:** Ein späterer
Abruf ersetzt den automatischen Titel durch den Seitentitel; eine beim
Anlegen geleerte Beschreibung hätte den Text dann verloren. Gilt so auch
für den Bestand. Im Bearbeiten-Formular steht sie unverändert.

**Automatisch vs. eigen** (`titleAuto`): automatisch gewählte Titel tragen
das Merkmal; der Abruf (`fetch-run.ts`) wählt nur bei ihnen (bzw. bei
Bestand mit altem Titel aus der Adresse, `isAutoTitle`) neu. Wer den Titel
ändert, setzt einen eigenen — den überschreibt nichts mehr. Leeren =
wieder automatisch.

**Bestand:** kein Massenumbau. Automatische Titel verbessert der nächste
Abruf („Neu abrufen“). Für nichtssagende Titel (auch eigene wie „Reddit“
und alte Titel aus der Adresse) zeigt die Detailseite einen
**Titelvorschlag** (`suggestedBookmarkTitle`) aus dem Gespeicherten;
**Übernehmen** setzt den Titel leer → der Dienst wählt genau diesen
Vorschlag (`applySuggestedTitleAction`, mit `baseVersion`).

**Sicherheit:** Alle Kandidaten sind fremder Text: Steuer-, Richtungs- und
unsichtbare Zeichen raus (`cleanTitleText`), Leerraum zusammengefasst,
höchstens 200 Zeichen; angezeigt nur als Textknoten, über MCP in
Daten-Markierungen. Der Abruf bleibt der einzige Netzweg (Admin-Schalter,
SSRF-Schutz).

**MCP:** `create_link` ohne `title` und `refetch_link` nutzen dieselbe
Titelwahl (über `createBookmark` bzw. den Abruf); `update_link` mit leerem
Titel wählt automatisch.

## Zielseiten abrufen

**Schalter** (`lib/bookmarks/fetch-settings.ts`, InstanceSetting
`bookmarks.fetch.enabled`, **Standard aus**): nur Admins über die
Web-Sitzung, Abschnitt in **Verwaltung → Administration**
(`components/bookmarks/fetch-settings-section.tsx`), AuditLog. Einschalten
stellt den Job `bookmark.fetch.backfill` ein: Er reiht alle Links im
Zustand `NEVER` ein, einen je 3 s (`BACKFILL_SPACING_MS`), je Lauf höchstens
500 und stellt sich dann selbst erneut ein. Ausschalten wirkt sofort: Der
Worker prüft den Schalter vor jedem Abruf; wartende Jobs enden ohne Abruf
(Zustand zurück auf `NEVER` bzw. `FETCHED`). Gespeicherter Seitentext bleibt
erhalten und durchsuchbar. Der Schalter gibt außerdem das Laden von Dateien
per MCP-Parameter `url` frei (nur zusammen mit der Key-Fähigkeit „Darf
Dateien von Adressen laden“, [mcp.md](mcp.md#binärdateien)); Ausschalten
sperrt auch diesen Weg sofort. Die Datenschutzerklärung folgt dem Schalter
([rechtliches.md](rechtliches.md)).

**Einreihen** (`lib/bookmarks/fetch.ts`): nach dem COMMIT von Anlegen und
Adressänderung (`requestBookmarkFetchIfEnabled`), über „Neu abrufen“
(`refetchBookmark`, EDITOR, Audit) und den Bestandslauf. Ein Job je Link
(dedupeKey `bookmark.fetch:<id>`, 3 Versuche); „Neu abrufen“ während eines
wartenden Wiederholungsversuchs zieht ihn vor. Der Handler löst beim Start
seinen dedupeKey (eine Änderung während des Laufs stellt einen neuen Job
ein) und nimmt ihn bei einer Wiederholung zurück, sofern kein neuerer Job
ihn hält — sonst endet er. Zustandsänderungen des Abrufs setzen `updatedAt`
nicht (rohes SQL bzw. ausdrücklich gesetzt).

**Abruf** (`lib/bookmarks/fetch-run.ts`, Handler
`worker/handlers/bookmarks.ts`):
1. Schalter prüfen; Höflichkeitsabstand je Host (2 s, je Worker-Prozess)
   und höchstens 2 Abrufe gleichzeitig.
2. `safeFetch` (`lib/bookmarks/fetch-http.ts`) mit SSRF-Schutz — siehe
   [sicherheit.md](sicherheit.md#ausgehende-abrufe-von-zielseiten):
   nur `http`/`https`, keine Zugangsdaten, nur Standard-Port, keine internen
   Namen, DNS auflösen und **jede** Adresse prüfen (`isPublicAddress` aus
   `lib/git/mirror-url.ts`), Verbindung nur zu den geprüften Adressen
   (eigener `lookup`, kein zweites DNS → kein Rebinding), Weiterleitungen
   von Hand (höchstens 5, jedes Ziel neu geprüft), 15 s gesamt, 3 MB
   entpackt (Abbruch beim Lesen, auch gegen gzip-Bomben), nur `text/html`,
   `application/xhtml+xml`, `text/plain`, `application/pdf`. GET ohne
   Cookies, ohne Referer, neutraler User-Agent
   `Mozilla/5.0 (compatible; DigitalBrain-Linkabruf/1.0)`.
3. Text gewinnen (`lib/bookmarks/page-text.ts`): Zeichensatz (BOM >
   Kopfzeile > `<meta charset>` > UTF-8 > Windows-1252), HTML über
   `htmlparser2` — Titel, Meta-Beschreibung (auch `og:`), sichtbarer Text
   ohne Skripte, Stile, Navigation, Kopf-/Fußbereiche, Formulare und
   versteckte Elemente; mit genug Text in `<main>`/`<article>` nur dieser.
   PDF über `extractDocument` (`lib/rag/extract-safe.ts`, im Rechen-Thread).
   Steuerzeichen (auch NUL) fliegen raus; höchstens 100 000 Zeichen.
   Dazu Eckdaten für die Erstauswertung in `contentMeta`: Website-Name,
   Veröffentlichung, Sprache, Autor bzw. PDF-Metadaten
   ([erstauswertung.md](erstauswertung.md#eckdaten)).
4. Speichern unter Zeilensperre, nur wenn die Adresse noch dieselbe ist
   (sonst verworfen — der neue Abruf ist schon eingereiht). Titel nur neu
   wählen, wenn er automatisch ist ([Titelwahl](#titelwahl), Seitentitel
   zuerst, nichtssagende übersprungen), Beschreibung nur, wenn sie leer
   ist; dann zählt `version` hoch (offene Bearbeiten-Formulare bekommen einen Konflikt).
   Audit `bookmark.fetch`, Ereignis `bookmark.fetched`, danach
   `requestIndex`.

**Zustände und Fehler:**

| `fetchState` | Bedeutung | Wiederholung |
|---|---|---|
| `NEVER` | noch nie abgerufen (oder Schalter aus) | — |
| `PENDING` | eingereiht bzw. wartet auf neuen Versuch (`fetchError` nennt den letzten Fehler) | — |
| `FETCHED` | abgerufen; Text in `contentText` (`fetchError` = Hinweis, wenn gekürzt) | — |
| `FAILED` | Status 4xx/5xx, Zeitlimit, DNS, Verbindung, TLS | 5xx, 429, 408, Zeitlimit, DNS, Verbindung: bis 3 Versuche mit Backoff; 4xx sofort endgültig |
| `BLOCKED` | Adresse nicht erlaubt (intern, Port, Zugangsdaten, Weiterleitung dorthin) | nie |
| `UNSUPPORTED` | Inhaltstyp, zu groß, unbekannte Kodierung, kein lesbarer Text | nie |

Bei jedem endgültigen Ergebnis ohne Erfolg wird früherer Seitentext
verworfen (der Index folgt dem letzten Abruf).
Fällt ein eingereihter Abruf aus (Ort oder Link inzwischen archiviert, Schalter
aus), bleibt der gespeicherte Text samt Kürzungshinweis: `requestBookmarkFetch`
merkt ihn als `contentMeta.truncated`, `runBookmarkFetch` setzt ihn zurück
(Issue #180).

**Entscheidungen:**
- **robots.txt wird nicht ausgewertet.** Der Abruf ist kein Crawler: Er
  holt genau die eine Seite, die eine Person selbst gespeichert hat, auf
  deren Veranlassung (wie ein Browser oder eine Link-Vorschau; Suchmaschinen
  behandeln von Nutzern ausgelöste Abrufe ebenso). Es werden keine
  Folgeseiten, Bilder, Skripte oder Stile geladen. Dafür: Abstand je Host,
  höchstens 2 gleichzeitig, gedrosselter Bestandslauf, Wiederholungen nur
  bei vorübergehenden Fehlern und höchstens 3.
- **Instanzweiter Schalter statt Opt-in je Link:** einfacher zu verstehen
  und in der Datenschutzerklärung eindeutig. Das Feld `fetchEnabled` bleibt
  ungenutzt (für ein mögliches Opt-out je Link).
- **`htmlparser2`** statt eigenem Auszug: robust gegen kaputtes HTML und
  Entities, klein (vier gepflegte Abhängigkeiten aus demselben Projekt,
  ohne Installationsskripte), nur im Worker geladen.
- **Grenzen fest im Code** (keine neuen Variablen): 15 s, 3 MB, 5
  Weiterleitungen, 100 000 Zeichen Text, 2 s je Host.
- **Ports:** nur der Standard-Port des Schemas — Sonderports zeigen oft auf
  Verwaltungsoberflächen und sind für gespeicherte Lesezeichen selten.

**Grenzen:** Seiten, die ihren Inhalt erst mit JavaScript laden, liefern
wenig oder keinen Text („nicht auswertbar“). Seiten hinter Anmeldung oder
Cookie-Bannern liefern die Anmelde- bzw. Bannerseite. Manche Anbieter
sperren unbekannte Abrufer (403/429) oder liefern je Region anderes.
Shop-Kurzlinks folgen meist mehreren Weiterleitungen (höchstens 5) und
enden oft auf einer Seite mit wenig Text.

**Oberfläche:** `BookmarkFetchPanel` auf der Detailseite (nur sichtbar,
wenn eingeschaltet oder schon einmal abgerufen): Zustand mit Zeitpunkt,
Grund, Ziel nach Weiterleitungen, Titel und Beschreibung der Seite,
„Jetzt abrufen“/„Neu abrufen“ (EDITOR, eingeschaltet, nicht während des
Abrufs), Text der Seite einklappbar (Auszug bis 5000 Zeichen, nur als Text).
Live über `bookmark.fetched`, Rückfall `AutoRefresh`.

**MCP:** `get_link` nennt den Abrufstatus; Titel, Beschreibung, Ziel und
Grund der Seite stehen in einer eigenen Daten-Markierung, der Seitentext nur
mit `include_page_text` (Fenster `page_offset`/`page_max_chars`, höchstens
20 000 Zeichen je Aufruf) und als „third-party website“ markiert.
`refetch_link` ist ein Schreibwerkzeug (EDITOR am Ort wie „Neu abrufen“):
Ein Abruf ist eine Wirkung nach außen, aber keine neue Fähigkeit —
`create_link` löst ihn ebenso aus. Details: [mcp.md](mcp.md).

## YouTube-Untertitel

**Zweck** (Issue #98): Ist ein Link ein YouTube-Video, holt „Transkript von
YouTube holen“ die **vorhandenen** Untertitel (auch automatisch erzeugte)
als Transkript mit Zeitmarken. Entscheidung des Eigentümers: nur Untertitel
— kein Download der Mediendatei, keine Tonspur, kein Whisper.

**Erkennen** (`lib/bookmarks/youtube.ts`, rein, auch im Browser):
`youtubeVideoId` akzeptiert `youtube.com`/`www.`/`m.` mit `/watch?v=`
(genau ein `v`), `/shorts/`, `/embed/`, `/live/`, `/v/`; `youtu.be/<id>`;
`music.youtube.com` nur mit `/watch?v=`; `youtube-nocookie.com/embed/`.
Id genau 11 Zeichen `[A-Za-z0-9_-]`; keine Sonderports, keine
Zugangsdaten. `youtubeTimeUrl(id, s)` = `…/watch?v=<id>&t=<s>s`.

**Abruf** (`lib/bookmarks/youtube-fetch.ts`, nur Server, synchron in der
Anfrage — zwei kleine Anfragen, je höchstens 15 s):
1. `POST https://www.youtube.com/youtubei/v1/player` mit dem Kontext des
   Clients **ANDROID_VR** (Angaben aus yt-dlp, `YOUTUBE_CLIENT`) →
   Abspielbarkeit und Spurliste (`captionTracks`: Adresse, Sprache,
   `kind: asr` = automatisch erzeugt, `vssId`).
2. `GET` der gewählten Spur (`/api/timedtext`, `fmt=json3`; `tlang` wird
   entfernt — nie eine Übersetzung).

Warum dieser Weg (Stand 12/2026): Die Spur-Adressen des Web-Clients
(Watch-Seite) verlangen inzwischen ein PO-Token (`exp=xpe`) und liefern
ohne es eine leere Antwort; die Watch-Seite landet in der EU oft auf der
Zustimmungsseite. Laut PO-Token-Übersicht von yt-dlp braucht `android_vr`
weder für Player noch für Untertitel ein Token. Einmal von Hand geprüft
(08.12.2026, privater Anschluss): Player 200 mit sechs Spuren, Untertitel
als json3 200. **Keine offizielle Schnittstelle:** YouTube ändert Clients,
sperrt Rechenzentrums-Adressen („Sign in to confirm you're not a bot“) und
kann ein Token einführen — das endet als „abgelehnt“ mit Meldung; dann
`YOUTUBE_CLIENT` nachziehen.

Netz über `safeRequest` (`fetch-http.ts`): alle SSRF-Prüfungen, Host-Liste
nur `www.youtube.com` (auch für Weiterleitungen; eine Umleitung zur
Zustimmungs- oder Anmeldeseite bricht ab), POST ohne Weiterleitung, 3 MB
(Player) bzw. 8 MB (Untertitel), nur JSON/XML, keine Cookies, keine
Anmeldung, kein API-Schlüssel. Test-Ausnahme `YOUTUBE_TEST_ORIGIN` (nur
mit `_test`/`_e2e`-Datenbank).

**Antworten lesen** (`youtube-captions.ts`, rein, zod): Player-Antwort →
Spuren bzw. „keine Untertitel“ (spielbar, ohne Spuren), „nicht abrufbar“
(privat, gelöscht, Anmeldung/Alter), „abgelehnt“ (Bot-Erkennung, fremdes
Video, Unsinn). Untertitel: json3, XML Format 3 (`<p t d>`), altes XML
(`<text start dur>`); Entities (auch doppelt kodiert), Steuerzeichen raus,
`normalizeSegments` aus der Transkription. Leere Antwort mit 200 (so lehnt
YouTube token-pflichtige Abrufe ab) → abgelehnt.

**Spurwahl** (`chooseTrack`): manuell Deutsch → manuell in der
Originalsprache (= Sprache der automatisch erzeugten Spur) → automatisch
erzeugte → erste manuelle. Die Oberfläche bietet nach dem ersten Abruf alle
Spuren an (gespeichert in `tracks`).

**Fehlerarten** (`YOUTUBE_ERROR_TEXT`): `NO_CAPTIONS` „Dieses Video hat
keine Untertitel.“, `REJECTED` „YouTube hat den Abruf abgelehnt – später
erneut versuchen.“ (429/403/401, Bot, Umleitung, HTML statt Daten, leere
Antwort), `UNAVAILABLE`, `TRACK_MISSING`, `FAILED` (Netz, Zeitlimit).
Schalter aus → `ValidationError` „Links abrufen ist ausgeschaltet …“, kein
Video → „Dieser Link ist kein YouTube-Video.“

**Ablage:** eigene Tabelle `BookmarkTranscript` (Migration
`20261224100000_link_transkript`, rein ergänzend; höchstens eine Zeile je
Link, Kaskade): `videoId`, `source` „YOUTUBE“, Text, Abschnitte
`[{start,end,text}]`, Sprache und Name der Spur, Art `MANUAL | AUTO`,
abgerufen am/von, angebotene Spuren, letzter Fehler. Bewusst **nicht**
`Transcript` verallgemeinert: Das hängt fest an `FileVersion` und trägt
Warteschlange, Endpunkt und Fortschritt — für einen Abruf auf Knopfdruck
unnötig, und die gerade fertige Datei-Transkription bleibt unberührt.
Erneutes Holen ersetzt (Rückfrage in der Oberfläche); ein Fehlversuch lässt
ein vorhandenes Transkript stehen und merkt sich nur den Fehler. Neue
Adresse mit anderem (oder keinem) Video löscht die Zeile
(`updateBookmark`); gilt nur, solange `videoId` zur Adresse passt.
Verschieben: zieht mit; Löschen: Kaskade.

**Dienste** (`lib/bookmarks/transcript.ts`):

| Funktion | Recht | Hinweis |
|---|---|---|
| `getBookmarkTranscript(actor, id)` | VIEWER | Video-Id, Transkript, Fehler, Spuren, `canFetch`/`canWrite` (EDITOR, nicht archiviert), Schalter |
| `fetchBookmarkTranscript(actor, id, { trackId? })` | EDITOR, nicht archiviert (Regel 7) | Schalter an, YouTube-Video, Anfragegrenze `youtubeTranscript` (10 je 10 min je Nutzer bzw. Key); Audit `bookmark.transcript_fetch` (auch Fehlversuche, mit Code), Ereignis `bookmark.fetched`, nach Erfolg `requestIndex` |
| `bookmarkTranscriptToNote(actor, id)` | EDITOR (über `createNote`) | Notiz „Transkript: Titel des Links“ am Ort, `transcriptNoteMarkdown` mit Verweis auf den Link und Herkunftszeile |

**Suche:** Die Link-Quelle liefert die Abschnitte im Feld `transcript`;
Chunks mit `time`, Treffer „Transkript bei m:ss“ mit `…/links/<id>#t=<s>`.
Als Stand gilt zusätzlich `BookmarkTranscript.fetchedAt` (der Abruf setzt
`updatedAt` des Links nicht). Die Kurzfassung bekommt den Text mit.

**Oberfläche:** `BookmarkTranscriptPanel` (`transcript-panel.tsx`) auf der
Detailseite, nur bei YouTube-Videos: Knopf „Transkript von YouTube holen“
bzw. „Erneut von YouTube holen“ (mit Rückfrage), Sprachwahl, Fehler,
Hinweis bei ausgeschaltetem Schalter bzw. Archiv, `TranscriptText` mit
`youtubeVideoId` — Zeitmarken sind externe Links (`target="_blank"
rel="noopener noreferrer"`), **kein** eingebetteter Player, CSP
unverändert; `#t=…` hebt den passenden Absatz hervor. Herkunftszeile
„Text aus den YouTube-Untertiteln …“, bei automatisch erzeugten mit
Warnung. Kontexthilfe `linkTranskript`.

**Öffentlich teilen:** `lib/shares/public.ts` liest vom Link nur Titel,
Adresse und Beschreibung — das Transkript erscheint dort nicht.

**MCP:** `get_link` liefert das Transkript (siehe [mcp.md](mcp.md)); ein
Werkzeug zum Holen gibt es nicht (nur in der Web-Oberfläche).

**Tests:** `tests/misc/youtube.test.ts` (Video-Id, Zeitmarken, Spurwahl,
Player-Antwort, Spur-Adresse, json3/XML, Ablauf mit Schein-Abruf, Host-Liste
von `safeRequest`), `tests/db/youtube-transcript.db.test.ts` (Erfolg,
Sprachwahl, keine Untertitel, abgelehnt, Schalter aus, kein Video, Rechte,
Anfragegrenze, Archiv, neue Adresse, Index mit Zeitmarke, Notiz, MCP
`get_link`), `e2e/youtube-transkript.spec.ts` (`@pflicht`, Schein-YouTube
`scripts/youtube-fake.mjs`).

**Tests:** `tests/misc/bookmark-title.test.ts` (Titelwahl: Reddit-Beitrag
und -Kurzlink, TikTok, YouTube, Zeitungsartikel, nackte Domain, Tracking,
Umlaute/Prozentkodierung, langer Text, Steuerzeichen, nichtssagende vs.
echte Titel), `tests/db/bookmark-title.db.test.ts` (Teilen → Link statt
Notiz, Begleittext als Beschreibung, ausdrücklich Notiz, langer Text bleibt
Notiz; Abruf verbessert nur automatische Titel, eigener bleibt, leer =
automatisch; Bestand und Vorschlag; Anlegen ohne Titel),
`tests/misc/bookmark-url.test.ts` (Normalisieren, ohne Schema,
gefährliche Schemata, Zugangsdaten, Steuerzeichen, Länge, Titel, „nur eine
Adresse“), `tests/misc/bookmark-fetch.test.ts` (SSRF: interne IPv4/IPv6,
IPv4-in-IPv6, NAT64, 6to4, Kurzformen, Namen, Ports, Zugangsdaten, DNS mit
gemischten Antworten; Weiterleitung auf intern; Rebinding — DNS wird nur
einmal gefragt, verbunden nur mit der geprüften Adresse; Zeit- und
Größenlimit samt gzip-Bombe; Inhaltstypen; Statuscodes; keine Cookies;
Zeichensätze; HTML-Auszug; Index-Dokument), `tests/db/bookmarks.db.test.ts`
(Anlegen mit Audit und Index-Job, Doppel-Erkennung je Ort, Rechte VIEWER /
Topic-Rolle NONE / Fremde, API-Key READ/WRITE mit Kanal `API_KEY`, Ändern
mit `baseVersion`, Filter, Verschieben samt Chunks, Löschen samt Index,
Suche mit Rechte- und Quellartfilter, Übersicht, Schnellnotiz-Ziel),
`tests/db/bookmark-fetch.db.test.ts` (Schalter nur Admin/Web, Bestandslauf
gedrosselt, Einreihen bei Anlegen/neuer Adresse, „Neu abrufen“ mit Rechten,
Lauf mit Titel-/Beschreibungsregel und unverändertem `updatedAt`, Suche
findet Seitentext, blockiert, nicht unterstützt, Wiederholung und
endgültiger Fehler, ausgeschaltet während des Wartens, Adressänderung
während des Abrufs), `tests/db/mcp.db.test.ts` (Werkzeuge der Gruppe,
Doppel, Konflikt, Suche mit Typ `link`, Seitentext nur in Daten-Markierung
und seitenweise, Treffer aus der Seite gekennzeichnet, `refetch_link`),
`e2e/links.spec.ts` (Schnellfeld, Doppel-Hinweis, Bearbeiten, Verschieben,
Löschen, Filter, Übersicht und Suche, zweiter Nutzer ohne Recht, Schnellnotiz
„Als Link speichern“, Teilen-Ziel samt Reddit-Teilen mit sprechendem Titel
und „Als Notiz ablegen“; Mobilprofil: Reiter erreichbar, kein
waagerechtes Scrollen, Treffflächen), `e2e/links-abruf.spec.ts` (`@pflicht`:
einschalten, Datenschutz folgt, lokale Testseite abrufen, Titel aus der
Seite, Text nur als Text, Suche findet ein Wort nur von der Seite,
„Neu abrufen“, interne Adresse und Weiterleitung blockiert, nicht
auswertbarer Typ, mobil ohne Überlauf, ausschalten).
