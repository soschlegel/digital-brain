# Export als ZIP

**Zweck:** Ein Projekt (mit allen Topics, die die Person lesen darf) oder
ein einzelnes Topic als ZIP herunterladen — menschenlesbar und ohne die App
nutzbar, damit niemand in der App gefangen ist. Issue #53.

**Oberfläche** (`components/export/export-panel.tsx`): Abschnitt
„Exportieren“ auf der Übersicht eines Projekts bzw. Topics, für jede Person
mit Leserecht. „Exportieren …“ lädt zuerst eine Übersicht (Zahl der
Notizen, Dateien, Links, Grafiken, Aufgaben, Repos, Topics, ungefähre
Größe, was fehlt); „Als ZIP herunterladen“ ist danach ein gewöhnlicher Link
— der Browser lädt das ZIP selbst (nichts wird im Seitenspeicher gepuffert,
Fortschritt zeigt der Browser). Überschreitet der Export die Grenzen,
erscheint stattdessen die Meldung. Knöpfe am Handy 44 px hoch.

## Aufbau des Archivs

```
README.md                       was das ist, Zeitpunkt, Zahlen, Aufbau, Ausgelassenes
notizen/<titel>.md              Projekt-Wurzel (bzw. das Topic beim Topic-Export)
dateien/<ordner>/<name>
grafiken/<titel>.mmd | .excalidraw | .png
dateien.json                    nur wenn Dateien Stichworte haben
links.md, links.json
aufgaben.md
repos.md
topics/<kurzname>/…             je lesbarem Topic dasselbe (nur Projekt-Export)
```

- **Notizen:** aktuelle Fassung mit YAML-Kopf `title`, `id`, `created`,
  `updated` (ISO), `author`, `last_edited_by` (Anzeigename, nie E-Mail;
  `null` ohne Namen), `version`, bei Checklisten zusätzlich `checklist: true`,
  mit Stichworten `tags: ["…"]` ([stichworte.md](stichworte.md)) (beides
  sonst weggelassen, damit bisherige Exporte und GitHub-Sicherungen
  unverändert bleiben). `tasks.md` führt Kästchen aus Checklisten in einem
  eigenen Abschnitt „Aus Checklisten (n)“. Englische Schlüssel, weil Werkzeuge wie
  Obsidian, Hugo oder Pandoc sie so lesen.
- **Dateien:** Originalinhalt der aktuellen Version, Ordnerstruktur der App.
  Stichworte stehen daneben in `dateien.json` je Ort, weil das Original keinen
  Kopf tragen kann: `[{ id, name, path, tags }]`, `path` relativ zu dieser
  Datei, nur Dateien mit Stichworten. Hat keine welche, fehlt die Datei
  (bisherige Exporte und GitHub-Sicherungen bleiben unverändert).
- **Grafiken:** Mermaid-Quelltext (`.mmd`) bzw. Excalidraw-Szene
  (`.excalidraw`, in excalidraw.com zu öffnen); gespeicherte Vorschau als
  `<titel>.png` mit demselben Stamm.
- **Links:** `links.md` (lesbar) und `links.json` (Id, Adresse, Titel,
  Beschreibung, angelegt, geändert, Autor-Name, `tags` nur mit Stichworten). Der abgerufene Text der
  Zielseite (`contentText`, auch Titel/Beschreibung der Zielseite) fehlt
  bewusst: fremder Inhalt, oft groß, jederzeit neu abrufbar.
- **Aufgaben:** `aufgaben.md` mit offenen und erledigten Aufgaben aus dem
  Index (Fälligkeit nur aus `@Datum`, ohne Vorschläge; Link auf die Notiz im
  ZIP); die Wahrheit steht ohnehin
  in den Notizen. [Anmerkungen](aufgaben.md#anmerkungen) stehen eingerückt bei
  ihrer Aufgabe, verwaiste unter „Anmerkungen ohne Aufgabe (n)“ (dann gibt es
  die Datei auch ohne Aufgaben); interne Verweise darin werden umgeschrieben
  und zählen im README mit. Geladen erst beim Öffnen des Eintrags. Ohne
  Anmerkungen bleibt die Datei Byte für Byte gleich.
  [Verknüpfte Projekte](aufgaben.md#verknüpfte-projekte) fehlen bewusst: Ihre
  Namen gehen Empfänger des Exports womöglich nichts an.
- **Repos:** nur `repos.md` mit Name, Art, Standard-Branch und
  Clone-Adresse (`AUTH_URL` bzw. Adresse der Anfrage + `/git/…`), bei
  Spiegeln die Quelle. Das Repository selbst kommt nicht hinein — es kann
  sehr groß sein, und `git clone` liefert es vollständig samt Verlauf.
- **README.md** ist der **letzte** Eintrag im ZIP: Erst nach allen Notizen
  stehen die Zahlen der umgeschriebenen und nicht aufgelösten Verweise fest.

**Nicht enthalten** (steht auch im README): ältere Versionen (Notizen,
Dateien, Grafiken), Git-Repositories, abgerufener Seitentext von Links,
Mitglieder, Rechte, Einstellungen, Suchindex, Transfer-Ablage, Topics ohne
Leserecht. Versionen als Schalter gibt es bewusst nicht: Der Export dient
dem Weiterverwenden der Inhalte; vollständige Historie gehört in die
Sicherung ([../betrieb/sicherung.md](../betrieb/sicherung.md#export-ist-keine-sicherung)).

### Archiv

Inhalte archivierter Topics werden wie die archivierter Projekte mit
exportiert (Leserecht genügt); das README nennt archivierte Topics und die
Zahl archivierter Notizen/Links. Archivierte Notizen tragen im Kopf
`archived: true`, archivierte Links in `links.json` `archived: true` und in
`links.md` „· archiviert“; ihre Kästchen stehen in `aufgaben.md` unter „Aus
archivierten Notizen“. Alle Zusätze nur, wenn gesetzt — bisherige Exporte
und GitHub-Sicherungen bleiben Byte für Byte gleich.

## Verweise

`lib/export/rewrite.ts` nutzt den Parser der Verweise
(`findReferenceSpans` in `lib/content/reference-parse.ts` — Fundstellen mit
Position, sonst dieselbe Erkennung wie `extractReferences`). Erkannt werden
`/verweis/<art>/<id>`, `/api/files/<id>/content`, `/api/grafiken/<id>/vorschau`,
ältere Detailadressen und absolute Adressen der eigenen App; Codeblöcke und
Inline-Code bleiben unberührt.
- Ziel im Export → **relativer Pfad** im ZIP (prozentkodiert je Teil,
  Klammern als `%28`/`%29`). Die Vorschau-Adresse einer Grafik zeigt auf die
  PNG, sonst auf den Quelltext.
- Link (Bookmark) im Export → direkt die gespeicherte Web-Adresse (das
  „Ziel“ eines Links liegt außerhalb der App).
- Ziel nicht im Export (anderer Ort, kein Leserecht, gelöscht) → Adresse
  bleibt unverändert, Anzahl im README.

## Dateinamen (`lib/export/names.ts`)

Aus Titeln bzw. Namen abgeleitet und bereinigt: NFC, Steuerzeichen →
Leerzeichen, unsichtbare und Richtungszeichen (z. B. U+202E) entfernt,
`<>:"/\|?*` → `_`, Leerraum zusammengefasst, keine führenden Punkte, keine
Punkte/Leerzeichen am Ende, nie leer (Ersatz „Notiz“, „Datei“, „Grafik“),
höchstens 100 Zeichen (nach Codepunkten, Endung bleibt), reservierte
Windows-Namen (`CON`, `NUL`, `COM1` …, auch `con.txt`) mit `_` davor.
Kollisionen je Ordner **ohne** Rücksicht auf Groß-/Kleinschreibung und
Normalform → „ (2)“, „ (3)“ …; Ordner und Dateien teilen sich den
Namensraum. Vergeben wird nach Anlagezeit, damit ein älterer Inhalt seinen
Namen behält, wenn ein neuer gleichen Namens dazukommt. Jeder Pfad läuft vor
dem Schreiben durch `assertSafeZipPath` (relativ, kein `..`/`.`, kein
Backslash, keine Laufwerksangabe) — Schutz vor „Zip Slip“ beim Entpacken.
Namen im ZIP sind UTF-8 und so gekennzeichnet (Bit 11, setzt yazl immer).
Download-Name: `digital-brain-<kurzname>-<JJJJ-MM-TT>.zip` (Topic:
`<projekt>-<topic>`, Datum in Europe/Berlin).

## Technik (`lib/export/archive.ts`, `lib/export/entries.ts`)

- **Gemeinsame Quelle:** `exportEntries` (`lib/export/entries.ts`) liefert
  aus dem Plan die Einträge (Pfad, Öffner für den Inhalt, Kompression,
  Zeitstempel) samt README als letztem Eintrag. Das ZIP und die
  [Sicherung nach GitHub](github-sicherung.md) verwenden dieselbe Liste;
  das README bekommt dort eine Git-Fassung ohne Zeitstempel
  (`readmeMarkdown(…, { target: "git" })`).

- **Bibliothek:** `yazl` (MIT, eine Abhängigkeit `buffer-crc32`, keine
  Installationsskripte): erzeugt ZIPs als Stream, ZIP64 automatisch (über
  4 GB bzw. 65 535 Einträge), UTF-8-Namen, je Eintrag „speichern“ oder
  „deflate“, und `addReadStreamLazy` — ein Eintrag wird erst geöffnet, wenn
  er an der Reihe ist. Keine vorhandene Abhängigkeit kann das: `mammoth`
  bringt `jszip` mit (baut das ganze Archiv im Speicher). `archiver` hat
  deutlich mehr Abhängigkeiten, `fflate` kein ZIP64.
- **Streaming:** Der Plan (`lib/export/service.ts`, `buildExportPlan`)
  enthält nur Metadaten und Pfade. Notizen und Grafiken lädt das Archiv
  einzeln aus der Datenbank, Dateien fließen als Stream aus der Ablage —
  gleichzeitig offen ist höchstens EIN Inhalt. Gegendruck über `pipe` bis
  zum Web-Stream der Antwort.
- **Kompression:** zlib-Streams (Threadpool, blockiert den Server nicht);
  bereits komprimierte Formate (jpg, png, pdf, zip, mp4, docx …) nur
  gespeichert.
- **Abbruch:** `req.signal` bzw. ein abgebrochener Antwort-Stream →
  sofort aufhören, offene Datei schließen, nichts mehr öffnen
  (`ExportAbortedError`, nicht protokolliert). Den `uncaughtException`-Schutz
  bei Verbindungsabbrüchen hat `server.ts` ohnehin für jede Anfrage
  (`guardClientAbort`).
- **Speicher:** flach, siehe „Messung“ unten.
- Ändert sich während des Exports etwas, gilt: Inhalte werden mit Ort
  nachgeladen (`findFirst` mit `projectId`/`topicId`); inzwischen gelöschte
  oder verschobene Notizen erscheinen als kurzer Hinweis, fehlende Dateien
  als leere Datei — beides zählt das README auf.

## Grenzen

`EXPORT_MAX_BYTES` (20 GiB, Größe der Inhalte vor dem Komprimieren, aus der
Datenbank summiert: Dateigrößen plus `octet_length` von Notizen, Grafiken,
Vorschauen) und `EXPORT_MAX_ENTRIES` (100 000) als Konstanten in
`lib/export/service.ts`. Überschritten → Meldung **vor** dem Start (Übersicht
und `ValidationError` beim Download), beim Projekt mit dem Hinweis, die
Topics einzeln zu exportieren.

## Rechte

- Nur **Web-Sitzung** (`canExportContent`/`requireExportAccess` in
  `lib/access`; die Routen nutzen ohnehin `requireActor`, das keine API-Keys
  kennt). Kein API-Key, kein MCP-Werkzeug: Ein Key ist für einzelne
  Zugriffe eines Assistenten gedacht; ein Komplett-Abzug über einen Key wäre
  ein stiller Massenabfluss, den niemand am Bildschirm auslöst. Wer die
  Inhalte maschinell will, nutzt die einzelnen MCP-Werkzeuge bzw. `git clone`.
- Projekt: `requireProjectView` (unsichtbar → 404); die Projekt-Wurzel nur
  mit Projekt-Rolle ab `VIEWER`, Topics nur mit wirksamer Rolle ab
  `VIEWER`. Topic: `requireContentRole(…, "VIEWER")`. Jede Inhaltsabfrage
  ist zusätzlich mit `readableWhere` gefiltert.
- Fremde Seiten dürfen den Export nicht auslösen: `Sec-Fetch-Site` muss
  `same-origin` oder `none` sein (fehlt die Kopfzeile, gilt die Anfrage als
  gleiche Herkunft).
- AuditLog `export.create` je Download (Ort, Zahlen, Größe, Dateiname) —
  nicht für die Übersicht. Ratenbegrenzung `export` (10 je 10 Minuten und
  Nutzer), Übersicht `lookup`.

## Routen

- `GET /api/export/vorschau?projectId=&topicId=` → JSON (Zahlen, Größe,
  `problem`).
- `GET /api/export?projectId=&topicId=` → `application/zip` als
  `attachment`, `Cache-Control: no-store`, `X-Accel-Buffering: no`, ohne
  Längenangabe (entsteht beim Senden). Hinter einem Reverse-Proxy: keine
  Pufferung nötig; bei großen Exports Zeitlimits beachten
  ([../betrieb/reverse-proxy.md](../betrieb/reverse-proxy.md)).

## Messung

Am 29.11.2026 lokal mit dem Produktions-Build (`node dist/server.js`,
Windows): Projekt mit einer 400-MB-Datei aus Zufallsdaten (für die Messung
angelegt und danach gelöscht), Arbeitsspeicher des Server-Prozesses alle
0,5 s gemessen.

| Lauf | vorher | Höchstwert | danach |
|---|---|---|---|
| voller Download (420 MB in 11 s) | 128 MB | 170 MB | 142 MB |
| Client liest gedrosselt 10 MB/s, bricht nach 10 s ab (105 MB) | 142 MB | 152 MB | 150 MB |
| zweiter voller Download | 150 MB | 168 MB | 151 MB |

Der Speicher wächst nicht mit der Größe des Exports; beim langsamen Client
greift der Gegendruck (kein Anstieg trotz 10 s Drosselung). Das ZIP war
vollständig (SHA-256 der Datei im ZIP gleich dem Hash in der Datenbank).

**Tests:** `tests/export/names.test.ts` (Bereinigung, reservierte Namen,
Länge, Kollisionen mit Groß-/Kleinschreibung und Normalform, bösartige
Titel/Ordner, relative Pfade), `tests/export/rewrite.test.ts` (Fundstellen,
Umschreiben, Nicht-Exportiertes, eigene Herkunft),
`tests/db/task-remarks.db.test.ts` (Anmerkungen),
`tests/db/export.db.test.ts` (Archiv im Prozess entpackt mit `yauzl`:
Aufbau, Kopf, Verweise relativ und Ziel vorhanden, Kompression, UTF-8;
Rechte: VIEWER mit Topic-Rolle NONE, nur Topic-Recht, Fremder 404, API-Key
abgelehnt; Grenzen, AuditLog, Abbruch schließt die offene Datei),
`e2e/export.spec.ts` (Projekt anlegen, exportieren, Download entpacken und
prüfen; zweiter Nutzer bekommt weniger; Topic-Export; fremde Herkunft 403;
Mobilprofil ohne Überlauf).
