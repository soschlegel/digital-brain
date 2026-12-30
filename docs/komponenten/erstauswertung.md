# Erstauswertung ohne KI und Texterkennung

**Zweck (Issues #60, #61):** Jede Datei mit Text und jeder abgerufene Link
bekommt eine Erstauswertung, die ohne Sprachmodell auskommt und immer
verfügbar ist: Kurzauszug und Stichworte, Eckdaten, erkannte Termine,
Geldbeträge und IBANs. Gescannte PDFs und Fotos liest vorher eine lokale
Texterkennung. Ein LLM ([llm.md](llm.md)) ergänzt das; sein Ergebnis hat
Vorrang, das regelbasierte bleibt Rückfall. Notizen bekommen keine
Erstauswertung (eigener Text; Termine dort: [kalender.md](kalender.md)).

## Ablauf

```mermaid
sequenceDiagram
  participant W as Worker rag.index
  participant X as Textauszug (Rechen-Thread)
  participant I as lib/insights
  participant O as ocr.run (Bahn für lange Läufe)
  W->>X: Datei laden (PDF/DOCX im Thread, lib/compute)
  X-->>W: Text, Eckdaten, „Scan“ + leere Seiten
  W->>I: onLoaded: analysieren, speichern (SourceInsight, SourceSummary RULES)
  I-->>O: Scan ohne erkannten Text → Job einreihen
  W->>W: zerlegen, Abschnitt „Automatische Kurzfassung“, einbetten
  O->>O: pdftoppm je Seite → tesseract (nice 19, 1 Thread)
  O-->>W: FileOcr speichern → requestIndex (nur bei neuem Text)
```

1. **Im Index-Lauf** (`runIndexJob`, Option `onLoaded`, gesetzt vom Handler
   `rag.index` in `worker/handlers/rag.ts`): `insightHook`
   (`lib/insights/hook.ts`) wertet die frisch geladene Quelle aus — VOR dem
   Abschnitt „Automatische Kurzfassung“, damit ein neuer Kurzauszug in
   DIESEM Lauf in den Index geht (kein zweiter Index-Lauf). Gleicher Text,
   gleiche Eckdaten, gleicher Regelstand (`sourceHash`, `RULES_VERSION`) →
   nichts geschrieben. Fehler der Auswertung lassen die Indexierung nicht
   scheitern.
2. **Speichern** (`lib/insights/service.ts`): Kurzauszug und Stichworte als
   `SourceSummary` mit `origin: "RULES"` (Anzeige, Suchindex und MCP wie die
   KI-Kurzfassung; Vorrang nur in `preferredSummary`). Eckdaten, Termine,
   Beträge, IBANs in `SourceInsight`.
3. **Texterkennung:** meldet der Auszug „Scan“ (PDF ohne Textebene bzw.
   ≥ 80 % Seiten mit weniger als 25 Zeichen; Rasterbild), reiht der Hook
   `ocr.run` ein — nur wenn eingeschaltet, Tesseract (und für PDFs
   pdftoppm) vorhanden (Probestart, 60 s gemerkt; ein Zeitlimit beim
   Probestart zählt als vorhanden, der Rechner ist dann nur ausgelastet;
   gemeinsam mit der [Transkription](transkription.md)) und für diesen Inhalt (SHA-256) noch kein Ergebnis da
   ist. Der Lauf speichert `FileOcr` und stellt nur bei gefundenem Text
   `rag.index` ein; `fileSource.load` setzt den Text in die leeren Seiten
   (vorhandene Textebene geht vor, `mergeOcr`).
4. **Bestand** (`lib/insights/backfill.ts`): Beim Start des Workers prüft
   `ensureInsightBackfill`, ob `InstanceSetting insights.rulesVersion` zum
   Code passt; sonst `insight.backfill`. Der reiht bis zu 100 Quellen ohne
   aktuelle Auswertung als `insight.analyze` mit Abstand
   `INSIGHT_BACKFILL_SPACING_SECONDS` (Standard 15 s) ein und stellt sich
   danach erneut ein; ohne Kandidaten merkt er sich den Regelstand.
   `insight.analyze` lädt die Quelle (Textauszug im Thread), wertet aus und
   speichert, stößt aber **keine Neuindizierung** an (NAS: ~2,5 s je
   Einbettungs-Abschnitt). Der Kurzauszug erscheint sofort auf der
   Detailseite, im Suchindex erst beim nächsten Index-Lauf der Quelle. Neu
   indexiert wird nur, wo die Texterkennung wirklich neuen Text liefert.
   Scheiternde Einzeljobs (FAILED) werden im selben Regelstand nicht erneut
   eingereiht (`rulesVersion` im Job); ein neuer Stand versucht es wieder.
   Einschalten der Texterkennung reiht die bekannten Scans ohne Ergebnis
   ein (`insight.backfill` mit `ocrOnly`, gleicher Abstand).
   **Archiviertes** Projekt oder Topic lässt der Lauf aus und merkt sich den
   Regelstand trotzdem. Deshalb stellt das Wiederherstellen
   (`lib/projects/archive.ts`) `insight.backfill` mit `projectId` bzw.
   `topicId` ein: nur Quellen dieses Orts ohne aktuelle Auswertung, gleicher
   Abstand, hinter schon wartenden Einzeljobs; der gemerkte Regelstand bleibt
   unberührt. Ist der Ort durch, reiht derselbe Lauf dessen **Scans ohne
   Texterkennung** ein (Issue #148), nur bei eingeschalteter Erkennung,
   gleicher Abstand, hinter schon wartenden `ocr.run`. Das betrifft Scans,
   deren Erkennung im Archiv eingeschaltet wurde, und solche, deren
   wartender Auftrag im Archiv verfiel (`runOcrJob` → `gone`).
   Keine doppelten Aufträge: Dateien mit wartendem oder laufendem `ocr.run`
   oder `insight.analyze` lässt der Teil „Scans erkennen“ aus; die
   Auswertung stellt den Auftrag selbst ein, mit Seitenliste. Lässt sich
   nichts einreihen (Tesseract fehlt), stellt er sich nicht erneut ein.

## Regelstand erhöhen (`RULES_VERSION`)

Dateien und Links speichern ihr Ergebnis; Notizen rechnen Termine bei jedem
Aufruf neu. Ändert sich eine Regel — auch in `lib/dates` —, muss
`RULES_VERSION` steigen, sonst bleibt der Bestand auf dem alten Ergebnis
(so geschehen am 22.12.2026 mit „Datum ohne Jahr“; Stand 2 holt das nach,
Issue #123). Der Wächter `tests/insights/rules-version.test.ts` vergleicht
feste Beispieltexte mit dem festgehaltenen Ergebnis des Standes
(`tests/insights/rules-version/<Stand>.json`) und schlägt sonst an; Ablauf im
Kopf der Datei.

Was die Neuauswertung mit Vorhandenem macht:

- **Bearbeitete Termine** (eingetragen oder „Kein Termin“) bleiben. Merker
  hängen am Schlüssel aus Zeile und Textstelle, nicht am Regelstand.
  Erkennt die neue Regel die Angabe nicht mehr, bleibt der gespeicherte
  Termin trotzdem, solange seine Zeile im Text steht (`keepMarkedDates`) —
  sonst fehlten „Im Kalender“ und der Link zum Termin, und ein verworfener
  Tag könnte als KI-Vorschlag wiederkommen. Er zählt nicht zu den höchstens 10.
- **Unbearbeitete** Vorschläge ersetzt das neue Ergebnis.
- **Kurzauszug und Stichworte** mit `origin: "RULES"` werden ersetzt; sie
  lassen sich nicht von Hand ändern. Die KI-Kurzfassung (`LLM`, auch eine
  gelöschte) ist eine eigene Zeile und bleibt.

## Regeln (`lib/insights/analyze.ts`, rein, getestet)

- Ausgewertet werden höchstens 150 000 Zeichen vom Anfang (Laufzeit gemessen
  unter 1,5 s für 1,5 Mio. Zeichen Eingabe, typisch wenige ms), Termine aus
  höchstens 3000 Zeilen. Längere Texte tragen
  `facts.partial`; die Anzeige nennt die Grenze (nur Dateien: Seitentext von
  Links kappt schon der Abruf bei 100 000 Zeichen). Die Lesedauer zählt den ganzen
  Text. Bestand: ab dem nächsten Index-Lauf der Quelle.
- **Kurzauszug:** die ersten (höchstens 80 betrachteten) ganzen Sätze, die
  nach Inhalt aussehen — 40 bis 400 Zeichen, mindestens 6 Wörter, ≥ 70 %
  Buchstaben, höchstens 40 % Großbuchstaben, Satzanfang groß, Satzende mit
  Punkt, keine Adressen/Links, keine Rahmentexte (Cookies, Anmeldung,
  Newsletter …). Überschriften, Listen, Tabellenzeilen sind eigene Blöcke;
  Zeilen eines Absatzes werden verbunden (Silbentrennung am Zeilenende
  aufgelöst). Höchstens drei Sätze bzw. rund 450 Zeichen.
- **Stichworte:** Häufigkeit ohne Funktionswörter (Deutsch, Englisch),
  gewichtet nach Länge, Großschreibung mitten im Satz und Vorkommen im
  Titel; ähnliche Formen (gemeinsamer Anfang ≥ 5, ≤ 3 Zeichen Unterschied)
  zusammen; höchstens 6, bei längeren Texten nur Wörter mit ≥ 2 Vorkommen.
- **Sprache:** Deutsch/Englisch nach Funktionswörtern (Verhältnis 1,5),
  sonst keine Angabe; eine Angabe des Dokuments bzw. der Seite geht vor.
- **Lesedauer:** Wörter / 200, mindestens 1 Minute.
- **Beträge:** Zahl mit Währung davor oder dahinter (€, EUR, Euro, $, USD,
  £, GBP, CHF), deutsche und englische Schreibweise, gleiche Beträge
  einmal, höchstens 20.
- **IBAN:** Länderlänge aus fester Tabelle (Europa) und Prüfziffer
  (ISO 13616, mod 97); Vierergruppen mit einzelnen Leerzeichen erlaubt.
- **Termine:** `findDates` aus `lib/dates` je Zeile (lange Zeilen
  satzweise), aber **nur ausdrückliche Daten** („12.01.“, „2027-01-12“,
  „15. Dezember“) — „morgen“ oder „Freitag“ in einem Dokument haben keinen
  sicheren Bezug. Bezug für Daten ohne Jahr: Erstelldatum des PDFs bzw.
  Veröffentlichung/Abruf des Links, sonst Hochladen; bis 90 Tage davor gilt
  ein Datum ohne Jahr als vergangen ([kalender.md](kalender.md)). Schlüssel
  `text:<16 hex>` wie bei Notizen. Höchstens 10.

## Eckdaten

| Quelle | Herkunft |
|---|---|
| PDF | pdf.js-Metadaten im Auszug (`DocumentMeta`: Titel, Autor, Seiten, Erstell-/Änderungsdatum, Sprache; Längen begrenzt, Steuerzeichen entfernt) |
| Link | beim Abruf (`lib/bookmarks/page-text.ts`): `og:site_name`/`application-name`, Veröffentlichung aus `article:published_time`, `datePublished` (Meta oder JSON-LD), `citation_publication_date`, `dc.date`, `<time datetime>` im Artikel (nur ISO-Datum 1990–2200), `<html lang>` (geprüftes Muster), Autor (keine Adressen). Gespeichert in `Bookmark.contentMeta`; PDF-Ziele mit ihren PDF-Metadaten. Ohne Angabe: Host als Website. |

Alles ist fremder Text: nur als Text anzeigen, nie als HTML.

## Texterkennung (`lib/ocr`)

**Technik-Entscheidung:** Tesseract 5 als Programm im Image (Debian-Paket)
mit den kleinen Sprachdaten `deu`/`eng` aus Debian, pdftoppm (poppler) zum
Rastern. Begründung: Auf der schwachen NAS-CPU ist natives Tesseract
deutlich schneller als eine WASM-Fassung (tesseract.js), es braucht kein
Laden von Sprachdaten zur Laufzeit und läuft wie die Transkription als
Kindprozess mit niedriger Priorität — der Worker bleibt frei. Eine
JS-Lösung bräuchte zum Rastern von PDFs zusätzlich ein Canvas (native
Abhängigkeit). Große Modelle (z. B. `tessdata_best`) kämen nach `DATA_DIR`;
sie sind nicht vorgesehen.

- **Sicherheit** wie `lib/transcription/tools.ts` (dessen `runTool` genutzt
  wird): nur `spawn` mit fester Argumentliste, Eingabe nur geprüfte Pfade
  unter `DATA_DIR` (`assertDataPath`: Blob bzw. Arbeitsordner
  `DATA_DIR/texterkennung/<id>-<zufall>`, danach gelöscht; Reste nach hartem
  Ende entfernt der [Worker](server-worker-ereignisse.md#worker-worker)), minimale
  Umgebung (plus `OMP_THREAD_LIMIT=1`, `TESSDATA_PREFIX`), nice 19,
  Ausgabe begrenzt (2 MB). An Tesseract geht nur, was mit der Kennung eines
  lesbaren Bildformats beginnt (`hasImageSignature`, `lib/ocr/image.ts`, Issue
  #187): Anderes liest das Programm als **Liste von Bildpfaden** und öffnete so
  fremde Bilder auf dem Server. Sonst heißt es „Die Datei ist kein Bild oder
  beschädigt“.
- **Grenzen:** `OCR_MAX_PAGES` (20) Seiten je Datei, `OCR_TIMEOUT_SECONDS`
  (900) je Datei, 180 s je Seite und Schritt, 200 dpi Graustufen; Bilder bis
  20 MB (PNG, JPEG, TIFF, WebP, BMP, GIF; kein SVG). Was nach dem Zeitlimit
  fehlt, bleibt ohne Text (Meldung am Ergebnis).
- **Hinweis bei der Seitengrenze** (Issue #167): Die Indexierung gibt die
  Seiten ohne Textebene mit (auch bei ganz gescannten PDFs alle); `requestOcr`
  kürzt die Liste auf die Grenze und merkt die ursprüngliche Zahl als
  `pagesTotal` im Auftrag. Das Ergebnis meldet „Nur n von m Seiten ohne Text
  wurden gelesen.“, auch wenn nichts erkannt wurde; das Zeitlimit zählt gegen
  dieselbe Gesamtzahl. Ohne Seitenliste (Bestandslauf „Scans erkennen“) kommt
  die Seitenzahl des PDFs aus der Erstauswertung (`knownPageCount`): „Nur n
  von m Seiten wurden gelesen.“, bei genau n Seiten kein Hinweis. Ist die
  Auswertung älter als die Fassung der Datei, gilt die Zahl als unbekannt; dann
  heißt es vorsichtig „Nur die ersten n Seiten wurden gelesen.“ Aufträge ohne `pagesTotal`
  (vor dem Update eingereiht) laufen ohne Hinweis; gespeicherte Ergebnisse
  bleiben, wie sie sind, weil derselbe Inhalt nicht noch einmal gelesen wird.
- **Weitere Hinweise** (Issue #173; Wortlaute in `lib/ocr/notes.ts`, gemeinsam
  mit dem Bildmodell):
  - Unlesbare Seiten: „4 Seiten ließen sich nicht lesen (Seiten 1, 2, 4 und
    weitere): Grund.“ — höchstens drei Seiten, der Grund nur, wenn er für alle
    derselbe ist. Seitengrenze bzw. Zeitlimit stehen dahinter. Scheitert schon
    das Umwandeln einer Seite (`lib/ocr/raster.ts`, auch „ohne Fehler, aber ohne
    Bild“), fehlt ebenfalls nur diese Seite (Issue #176). Bei zerstörten
    Bilddaten endet das echte pdftoppm mit Exit 0, meldet den Fehler und liefert
    ein leeres Bild: Findet sich darauf kein Text, heißt es „Die Seite ist
    vermutlich beschädigt“; „fehlgeschlagen“ ist
    die Datei erst, wenn sich keine Seite umwandeln ließ. Das Ende eines PDFs
    unbekannter Länge erkennt der Lauf an der Meldung von pdftoppm („Wrong page
    range given“), eine kaputte Seite gilt nicht mehr als Ende.
  - PDF mit weniger als 80 % Seiten ohne Text: Diese Seiten liest niemand
    (Last auf dem NAS); die Eckdaten merken ihre Zahl (`facts.skippedPages`),
    die Anzeige sagt „n Seiten ohne Text wurden nicht gelesen (eingescannt oder
    leer).“ „Mit KI lesen“ gibt es hier nicht: Die Datei gilt nicht als Scan,
    ihr Textauszug nimmt keinen erkannten Text auf. Erscheint mit dem nächsten
    Index-Lauf, auch bei schon vorhandenen Dateien.
  - Bilder, die nie gelesen werden (`ocrImageProblem`): „Nicht gelesen: Das
    Bild ist größer als 20 MB.“ bzw. „Dieses Bildformat wird nicht
    unterstützt …“ (AVIF, ICO, HEIC). Wird bei der Anzeige bestimmt, gilt
    also sofort für den Bestand.
  - Ein Ergebnis einer früheren Fassung (anderer SHA-256) zeigt die
    Detailseite nicht mehr an.
- **TIFF** (Issue #176) ist für die App ein Bild (`fileKind`), das Browser nicht
  anzeigen: `previewKind` meldet „other“, also keine Vorschau, kein Einbetten
  in Notizen (Link statt Bild) und nur als Download ausgeliefert. **Mehrseitige
  TIFF** liest der Lauf Seite für Seite wie ein PDF (Issue #180):
  `tiffPageCount` (`lib/ocr/tiff.ts`) zählt vorab die Verzeichnisse der Datei,
  ohne Bilddaten zu lesen, Tesseract bekommt je Aufruf eine Seite
  (`-c tessedit_page_number`). Damit gelten `OCR_MAX_PAGES` („Nur n von m Seiten
  wurden gelesen.“), 180 s je Seite und das Zeitlimit je Datei; eine unlesbare
  Seite kostet nur sich selbst. Eine Seite, die Tesseract nicht öffnen kann,
  endet mit Exit 0 ohne Text; erkannt wird sie an der fehlenden Zeile „Page n“
  oder an der Fehlerausgabe (`imageReadProblem`, Issue #187). Für die erste oder
  einzige Seite gibt es nur die Fehlerausgabe. Gekachelte und nach Farben
  getrennt gespeicherte TIFF kann die Bibliothek nicht lesen: „Diese Art von TIFF
  wird nicht unterstützt“. Bei manchen Schäden meldet sie nichts (verfälschtes
  Fax/G4, farbiges LZW); die Seite gilt dann als leer. Fehlt durch Abschneiden das
  Verzeichnis einer Seite, sind sie und alle dahinter nicht zählbar; gemeldet wird
  nur die erste davon.
  Eine eingebettete Vorschau zählt als Seite (wie bei Tesseract). Das Bildmodell nimmt TIFF
  (und BMP) nicht an, „Mit KI lesen“ gibt es dort nicht. Früher hochgeladene
  TIFF liest „Neu indexieren“.
- **„Erneut lesen“** (Issues #180, #182): Ließ sich von einer Datei **keine Seite
  lesen**, liest die App denselben Inhalt nicht von selbst neu. Der Knopf in der Erstauswertung (`retryOcr`) stellt
  `ocr.run` mit `force` ein; ohne Seitenliste, der Lauf bestimmt die Seiten ohne
  Textebene selbst (`textlessPages`, gemeinsam mit „Mit KI lesen“). `force` wirkt
  nur über ein solches Ergebnis hinweg, nie über ein anderes; das alte bleibt
  stehen, bis der neue Lauf ihn ersetzt. Kein Knopf und kein neuer Auftrag,
  solange `ocr.run` oder `llm.vision` für die Datei ansteht, die Erkennung
  ausgeschaltet ist oder ein Programm fehlt.
  Wann „keine Seite gelesen“ gilt, entscheidet allein `ocrReadNothing`
  (`lib/ocr/run.ts`) für Knopf, Dienst und Lauf: `FAILED`, oder `DONE` ohne Text,
  bei dem jede versuchte Seite scheiterte (Zeitlimit, Fehler von Tesseract,
  beschädigt); der Lauf speichert dann `pagesDone: 0`. Ein sauberer Lauf ohne Fund
  bekommt den Knopf nicht, auch nicht, wenn daneben einzelne Seiten unlesbar
  waren. Der Zustand bleibt in diesem Fall `DONE` („kein Text erkannt“ mit
  Hinweis): So steht der Hinweis auch neben einem späteren KI-Ergebnis
  (`ocrMessage`), und alte wie neue Ergebnisse sehen gleich aus. Ergebnisse von
  vor Issue #182 zählten gescheiterte Seiten in `pagesDone` mit; dort liest
  `noteSaysNothingRead` (`lib/ocr/notes.ts`) die Zahl aus dem Hinweis. Wer dessen
  Wortlaut ändert, muss die alte Form dort weiter erkennen. Ohne Knopf bleiben
  nicht eindeutige Altfälle: mehrseitige PDFs von vor Issue #173 (der Hinweis
  nannte nur eine Seite) und Läufe, die das Zeitlimit je Datei nach verschiedenen
  Fehlern beendete.
- **Bahn:** `ocr.run` läuft auf der Bahn für lange Läufe zusammen mit
  `transcription.run` (`TRANSCRIPTION_CONCURRENCY`, Standard 1); der
  Handler frischt die Sperre minütlich auf.
- **Ergebnis** `FileOcr` je Datei (Kaskade mit der Datei): SHA-256 des
  Inhalts, `DONE`/`FAILED`, Seiten `{page, text}`, Meldung, Dauer. Text mit
  weniger als 20 Buchstaben gilt als „nichts erkannt“ (Foto ohne Schrift).
  Neue Version = anderer SHA-256 = neue Erkennung.
- **Schalter** `InstanceSetting ocr.enabled` (Standard **an**; läuft lokal),
  Administration „Texterkennung für Scans und Fotos“ mit Zustand der
  Programme. Aus = kein neuer Lauf, ein eingereihter endet ohne Arbeit.
- **Bildmodell (KI Stufe 2):** Findet Tesseract nichts/kaum etwas, scheitert
  oder kann nicht laufen, liest an Orten mit „Scans und Fotos lesen“ das
  Bildmodell des KI-Endpunkts die Datei (`requestVisionIfNeeded` aus
  `insightHook` bzw. nach `ocr.run`; einmal je Inhalt; auf Wunsch „Mit KI
  lesen“). Ergebnis in derselben Tabelle `FileOcr` mit `engine: LLM`, die
  Erstauswertung nennt die Herkunft. Einzelheiten:
  [llm.md](llm.md#funktion-e-scans-und-fotos-lesen).

## Termine an Dateien und Links

Wie bei Notizen ([kalender.md](kalender.md)): Bestätigungsdialog
(`CalendarDialog`), Google-Link/.ics oder direkt eintragen. Der Dialog
kennt einen **Gegenstand** (`subject`): Notiz-Id bzw. `file:<id>` /
`bookmark:<id>` (`lib/calendar/source-entries.ts`, `parseSubject` mit zod;
Ids enthalten nie einen Doppelpunkt). Merker in `SourceCalendarEntry`
(eindeutig je Quelle und Schlüssel, ohne Fremdschlüssel, `removeIndex`
räumt ab). Direkt eintragen: `insertGoogleEventForSource`.

## Datenmodell (Migration `20261227100000_erstauswertung`, rein ergänzend)

`SourceInsight` (Quelle, `rulesVersion`, `sourceHash`, `facts`, `dates`,
`amounts`, `ibans`, `analyzedAt`), `SourceCalendarEntry`, `FileOcr` +
Enum `OcrState`, `Bookmark.contentMeta`.

Migration `20270115100000_texterkennung_hinweis` (ergänzend):
`FileOcr.ocrMessage` — Meldung der Texterkennung, wenn danach das Bildmodell
las ([llm.md](llm.md#funktion-e-scans-und-fotos-lesen)).

## Rechte

| Aktion | Wer |
|---|---|
| Erstauswertung, Termine, Stand der Texterkennung sehen | Leserecht am Ort der Quelle (`requireContentRole … VIEWER`) |
| Termin eintragen (eigener Kalender) | Leserecht; nicht in archivierten Projekten |
| „Kein Termin“ | `EDITOR` |
| „Erneut lesen“ | `EDITOR`, nicht im Archiv (`requireContentRole … { changes: true }`), AuditLog `ocr.request` |
| Texterkennung ein/aus | Admin, nur Web-Sitzung (`canAdministrate`), AuditLog `settings.ocr` |

Kein MCP-Werkzeug für Eckdaten, Texterkennung oder „Neu indexieren“; der Kurzauszug erscheint über `get_file`/
`get_link` wie die KI-Kurzfassung (Kennzeichnung „rule-based“).

## Oberfläche

Detailseite von Datei und Link: Abschnitt **Kurzfassung** (Hinweis
„regelbasiert, ohne KI“) und darunter **Erstauswertung**
(`components/insights/insight-panel.tsx`): Eckdaten, Stand der
Texterkennung (lädt sich während des Laufs neu; ließ sich keine Seite lesen, **Erneut
lesen**), Beträge und IBANs
hervorgehoben (`<mark>`), aufklappbare Zeile „n Termine erkannt“.

## Worker nicht blockieren (Issue #60)

`lib/compute/host.ts`: Textauszug aus PDF/DOCX je Aufruf in einem frischen
Worker-Thread mit Zeitlimit (180 s) und Speichergrenze (1 GB), Einbetten in
einem dauerhaften Thread; eingeschaltet nur im Worker-Prozess
(`configureComputeThreads`), Bündel `dist/compute-thread.js`. Nachweis:
`tests/db/worker-responsive.db.test.ts` — während ein 300-Seiten-PDF
indexiert wird (~590 Abschnitte, echtes Modell), kommen Probe-Jobs binnen
höchstens 3 s dran (gemessen: 30 Proben, längste Wartezeit 103 ms). Die
Texterkennung läuft ohnehin in Kindprozessen.

## Tests

- `tests/insights/analyze.test.ts`: Sätze, Kurzauszug, Stichworte, Sprache,
  Beträge, IBAN-Prüfziffer, Termine, Laufzeit bei sehr langem Text.
- `tests/insights/rules-version.test.ts`: Ergebnis fester Beispieltexte je
  Regelstand (Wächter für `RULES_VERSION`), Unterschied Stand 1 → 2.
- `tests/insights/pure.test.ts`: Eckdaten der Zielseite, Argumente und
  Bereinigung der Texterkennung, Zusammenführen mit der Textebene,
  Gegenstand im Kalender-Dialog.
- `tests/db/insights.db.test.ts`: Speicherung im Index-Lauf (Auszug im
  selben Lauf im Index), Vorrang LLM, Link-Eckdaten, Rechte und Merker der
  Termine, Aufräumen, Bestandslauf ohne Neuindizierung (fremde Altlasten
  der Test-Datenbank, etwa eine Datei ohne Inhalt in der Ablage, enden wie
  im Worker als FAILED und halten den Lauf nicht auf), neuer Regelstand mit eingetragenen, verworfenen und
  offenen Terminen, gescheiterte Jobs je Regelstand, Texterkennung mit
  Schein-Programmen (`scripts/ocr-fake/`), ausgeschaltet, nach dem
  Wiederherstellen von Topic und Projekt (Abstand, keine doppelten Aufträge,
  verfallener Auftrag, mehr als ein Schub, ohne Tesseract), Hinweis bei der
  Seitengrenze (teilweise und ganz gescannt, nichts erkannt, Zeitlimit, genau
  an der Grenze, alter Auftrag), weitere Lesegrenzen (Issue #173: einzelne
  Scanseiten, großes Foto und fremdes Format, mehrere unlesbare Seiten, ohne
  Seitenliste, neue Version, langer Text), einzelne kaputte Seiten und TIFF
  (Issue #176), Seitengrenze bei TIFF und „Erneut lesen“ (Issue #180), auch nach
  Zeitlimit an allen Seiten, nicht nach leerem Lauf (Issue #182).
- `tests/insights/ocr-read-nothing.test.ts`: die Regel dafür an gespeicherten
  Ergebnissen, auch in den Wortlauten früherer Fassungen.
- `tests/insights/ocr-image.test.ts`: Bildkennung und Fehlerausgabe von
  Tesseract (Issue #187); der Ablauf dazu in `tests/db/insights.db.test.ts`.
- `tests/insights/tiff.test.ts`: Seitenzahl eines TIFF (beide Bytefolgen,
  BigTIFF, Kreis, abgeschnitten).
- `tests/rag/compute-thread.test.ts`, `tests/db/worker-responsive.db.test.ts` (Issue #60).
- `e2e/erstauswertung.spec.ts`: PDF hochladen → Kurzauszug, Eckdaten,
  Termin, Betrag, IBAN; Termin in den Kalender (Link); Scan → Texterkennung
  mit Schein-Programmen → Text auffindbar; TIFF ohne Vorschau, aber gelesen;
  mehrseitiges TIFF; fehlgeschlagen → „Erneut lesen“ → gelesen;
  keine Seite lesbar → ebenso, leeres PDF ohne Knopf;
  Schalter in der Administration.

**Einmal von Hand im Image geprüft** (29.12.2026, Tesseract 5.3.0, pdftoppm
22.12.0, selbst erzeugte Scans): Seitenzahlen und Hinweise bei 25 und genau 20
Seiten, mit und ohne Seitenliste, zerstörte Bilddaten auf einer Seite,
mehrseitiges TIFF, Foto; am selben Tag Tesseract 5.3.0 mit
`tessedit_page_number` an vierseitigen TIFF (Little/Big Endian, BigTIFF,
abgeschnitten).

**TIFF im ganzen Ablauf im Image geprüft** (30.12.2026, Issue #187; Upload → Worker
→ Text → Suchindex, eigene Datenbank; Tesseract 5.3.0, Leptonica 1.82.0, libtiff
4.5.0, Sprachdaten 4.1.0, pdftoppm 22.12.0; selbst erzeugte A4-Seiten mit
Umlauten): ein- und dreiseitig (LZW, Deflate, JPEG, G4, Big Endian, BigTIFF),
20 und 23 Seiten bei Grenze 20, leer, zehn kaputte Dateien. Alle lesbaren Seiten
kamen mit dem richtigen Text an. „Erneut lesen“ nach echtem Zeitlimit las die
Datei. Nach `docker stop` mitten im Lauf liest der nächste Start sie von vorn;
nach hartem Ende (`docker kill`) damals erst, wenn die Sperre des Auftrags nach 30
Minuten verfällt (hier zurückgestellt). Seit Issue #189 geht es beim Neustart
desselben Containers nach etwa 10 Sekunden weiter; das ist mit dem gebündelten
Worker und Schein-Programmen auf dem Entwicklungsrechner geprüft, nicht im Image.
**Messung auf dem Entwicklungsrechner** (Ryzen 7 5800X, ein Thread, wenig Text je
Seite): 0,4–0,6 s je Seite, 20 Seiten in 8,5–11 s. Auf dem NAS dauert es länger.

**Nicht geprüft:** ein echtes Bildmodell, Erkennungsgüte bei schlechten Scans und
Laufzeit auf dem NAS.
