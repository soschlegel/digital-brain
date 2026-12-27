# Ähnliches

**Zweck:** Beim Öffnen und nach dem Anlegen höchstens drei Einträge zeigen,
die dem aktuellen sehr ähnlich sind — gegen Doppeltes und als Verbindung
ohne Verlinken (Wunsch einer Anwenderin, Dezember 2026). Baut auf den schon
gespeicherten Vektoren der Suche auf ([rag-suche.md](rag-suche.md)); kein
Modellaufruf beim Öffnen.

Code: `lib/rag/similar.ts` (Dienst, SQL), `lib/rag/similar-pick.ts`
(Auswahl und Schwelle, rein), `components/content/similar.tsx`
(Abschnitt auf den Detailseiten), `components/overview/similar-hint.tsx`
(Hinweis in der Schnelleingabe), `app/api/aehnliches/route.ts`,
`mcp/tools/similar.ts`.

## Dienst `findSimilar(actor, { type, id, limit = 3 })`

- **Quellarten** als Quelle und Ziel: Notiz, Datei, Link, Grafik
  (`SIMILAR_SOURCE_TYPES`). Repos nicht — Code-Dateien sind keine
  „Einträge“ und überschwemmten technische Notizen.
- **Ergebnis** `{ state, items }`: `pending` (noch kein Indexstatus oder
  „wartet“ — später fragen), `unavailable` (nicht indexierbar/Fehler),
  `ready` (Liste, oft leer). Je Eintrag Art, Kennung, Titel, Adresse, Ort
  („Projekt › Topic“), Ähnlichkeit, `archived`, `hidden`.
- **Abfrage:** Bis zu 8 Abschnitte der Quelle (nach Position, ohne den
  Abschnitt „Automatische Kurzfassung“) fragen je per `CROSS JOIN LATERAL`
  die 20 nächsten Abschnitte anderer Quellen (`embedding <=> src.embedding`,
  HNSW-Teilindex, `hnsw.iterative_scan = relaxed_order`, `ef_search` 100;
  die Suche nimmt inzwischen 200). Je Zielquelle zählt das beste Abschnitt-Paar. Die
  Schwelle gilt erst danach in `pickSimilar`: im SQL ließe sie den
  iterativen Scan bei Quellen ohne nahe Nachbarn bis zur Obergrenze laufen.
- **Kurzfassungen** zählen auf beiden Seiten nicht: Ihr gemeinsamer Aufbau
  (Überschrift „Automatische Kurzfassung“, „Stichworte: …“; die
  regelbasierte gibt es ohne KI) machte Fremdes einander ähnlich.
- **EXPLAIN** (Paket-Datenbank, 51 echte Notizen plus 20 000 Zufallsvektoren
  in einem zweiten Projekt): Ist der lesbare Bestand groß, nutzt jeder
  LATERAL-Zweig `Index Scan using "Chunk_embedding_hnsw_idx" … Order By:
  (embedding <=> s.embedding)` mit dem Lesefilter als `Filter` (8 ms). Ist
  er klein (nur ein Projekt lesbar), wählt der Planer richtigerweise den
  Index `projectId, topicId` und sortiert exakt (7 ms). Der Rechtefilter
  hebelt den Index also nicht aus; er entscheidet nur, welcher Weg billiger
  ist. Die Quelle selbst kommt über den Index `sourceType, sourceId`.
- **Zeit:** `findSimilar` im Mittel 11–14 ms (Höchstwert 120 ms beim ersten
  Aufruf mit Verbindungsaufbau), gemessen über 51 Notizen.

## Schwelle (`SIMILAR_MIN` = 0,895)

Gemessen mit dem echten Modell (multilingual-e5-small, q8) an 51 deutschen
Alltagsnotizen in zehn Bereichen (Haus, Garten, Familie, Gesundheit, Auto,
Finanzen, Reisen, Kochen, Arbeit, Technik), 1275 Paare, je Paar der beste
Abschnitt-Wert:

| Gruppe | Paare | Bereich | Beispiel |
|---|---|---|---|
| fast doppelt (derselbe Gedanke anders formuliert) | 10 | 0,902–0,961 | „Heizung entlüften“ ↔ „Heizkörper entlüften – so geht's“ 0,935 |
| gleiches Thema, andere Seite | 4 | 0,832–0,853 | „Heizung entlüften“ ↔ „Heizungswartung beim Installateur“ 0,853 |
| gleicher Bereich | 92 | 0,773–0,891 | „Wochenplan Abendessen“ ↔ „Kürbissuppe“ 0,891 |
| fremde Bereiche | 1169 | 0,723–0,877 | „Ferienbetreuung anmelden“ ↔ „Urlaubsantrag stellen“ 0,877 |

Nachgemessen über Arten hinweg: Link mit derselben Anleitung ↔ Notizen
0,940/0,960, Markdown-Datei mit dem Rezept ↔ Notizen 0,949/0,985.

Unterhalb der Doppelten überlappen alle Gruppen — „gleiches Thema“ lässt
sich vom Fremden nicht trennen. Quelle-zu-Quelle liegt höher als
Anfrage-zu-Text (`relevance.ts`), weil beide Seiten „passage:“-Texte
ähnlichen Aufbaus sind. Lieber nichts als Unsinn: 0,895 liegt zwischen dem
höchsten Nicht-Doppelten (0,891) und dem niedrigsten Doppelten (0,902).
Folge: „Ähnliches“ zeigt praktisch Doppeltes und fast Doppeltes; lose
Verwandtes erscheint nicht. **Grenzen:** Abstand nach beiden Seiten nur
etwa 0,005; lange Quellen mit vielen Abschnitten haben mehr Paare und damit
eher einen zufällig hohen besten Wert (deshalb höchstens 8 Abschnitte der
Quelle); Links mit abgerufener Zielseite und lange PDFs sind nicht
gemessen.

**Kurze Abschnitte** (`SIMILAR_MIN_SHORT` = 0,935, sobald einer der beiden
Abschnitte kürzer als `SHORT_CHARS` = 80 Zeichen ist, also bei Einzeilern): Bei Einzeilern prägt
der gemeinsame Aufbau („passage:“, Titel, Inhalt) den Vektor stärker als der
Inhalt. Gemessen an 14 Einzeilern mit Titel = Inhalt (91 Paare): derselbe
Gedanke 0,942–0,962, verwandt 0,923, fremd bis 0,911 — 21 fremde Paare lagen
über 0,895, darunter der in der Produktion gesehene Fall „Das ist ein Test
Eintrag“ ↔ „Audio von Sören“ (0,895). Die Abfrage liefert dafür die Länge des
kürzeren Abschnitts mit (`minChars`).

## Ausschlüsse und Reihenfolge

- Die Quelle selbst.
- **Schon verbunden** (Tabelle `NoteReference`, beide Richtungen): Notizen,
  die auf die Quelle verweisen (stehen unter „Verwendet in“), und — bei
  einer Notiz — alles, worauf sie verweist, also auch ihre eigenen Anhänge
  (der Editor fügt sie als Verweis ein). Ausgeschlossen statt
  gekennzeichnet: Der Hinweis soll Neues zeigen, und drei Plätze sind knapp.
- **Archivierte und ausgeblendete Projekte** wie in der Suche: enthalten
  (altes Wissen gilt auch als Doppeltes), aber gekennzeichnet
  („archiviert“, „ausgeblendet“) und hinter den übrigen.

## Rechte

Ausschließlich `lib/access`: Die Quelle prüft `requireContentRole(…,
"VIEWER")` (unsichtbar → 404, sichtbar ohne Recht → 403; API-Key-Scopes
inklusive); die Nachbarn filtert `readableScope` (über
`listVisibleProjects` + `scopeOfViews`, je Darstellung gemerkt) direkt im
SQL wie in der Suche. Beim Beschreiben (Titel aus der Registry) prüft der
Dienst den aktuellen Ort noch einmal gegen denselben Lesefilter. Titel
fremder Orte erscheinen nie — auch nicht über MCP oder den API-Endpunkt.

## Oberfläche

- **Detailseiten** von Notiz, Link, Datei und Grafik: Abschnitt
  **Ähnliches** (`data-testid="similar"`) unter „Verwendet in“, am Handy
  bei der Notiz im selben Block unter dem Text (`max-sm:order-3`), der
  schlanke Kopf bleibt unverändert. Je Eintrag Symbol, Titel (lange Titel
  umbrechen), „Art · Ort“ und ggf. „archiviert“. Nur sichtbar, wenn es
  etwas gibt; solange die Quelle nicht indexiert ist, nichts (die Seite lädt
  sich bei „wartet“ ohnehin selbst neu). Kontexthilfe `aehnliches`.
- **Nachgeladen:** `<Suspense fallback={null}>` innerhalb der Seite. Der
  Abschnitt steht dabei kurz zweimal im Dokument und trägt deshalb keine `id`
  (Name über `aria-label`, `tests/misc/similar-section.test.ts`). Die
  Seite prüft Rechte und ruft `notFound()` vor dem Rendern dieses Bereichs
  — die Antwort bleibt 404 (geprüft); nur der Abschnitt wird nachgestreamt.
  Fehler im Abschnitt werden protokolliert und zeigen nichts.
- **Schnelleingabe** (Übersicht, mit und ohne Eingang): Die Action liefert
  zusätzlich `created` (Notiz bzw. Link). `SimilarHint` fragt
  `GET /api/aehnliches` sofort, beim Echtzeit-Ereignis `rag.indexed` für
  genau diesen Eintrag und als Rückfall nach 2,5/6/12/25 s; sobald nicht
  mehr `pending`, Ruhe. Zeile „Ähnlich: <Titel> (+2)“ unter dem Feld
  (`quick-similar`), „+2“ führt zum neuen Eintrag (dort steht „Ähnliches“
  vollständig). Ein `aria-live`-Bereich bleibt immer da (leer `sr-only`).
  **Warum so:** kein Modell im Web-Prozess, kein Blockieren des Sicherns,
  kein Suchen beim Tippen; der Worker indexiert ohnehin (gemessen: Hinweis
  0,9–1,4 s nach „Sichern“). Den getippten Text vorher einzubetten hätte
  eine Einbettung im Web-Prozess gekostet (wie die Suche; der erste Aufruf
  lädt dort das Modell) — für einen Hinweis, der Sekunden später ohnehin kommt.
- **Notiz-Editor:** sucht beim Anlegen nicht; die gespeicherte Notiz zeigt
  danach „Ähnliches“.
- **Persönlicher Schalter „Ähnliches anzeigen“** (Einstellungen →
  Darstellung, `switch-aehnliches`; Spalte `UserPreference.similarShown`,
  Standard an, Migration `20270106100000_startansicht`; Dienst
  `setSimilarShown`/`getStartPrefs` in `lib/preferences/service.ts`, nur
  Web-Sitzung). Aus heißt: Der Abschnitt auf den Detailseiten sucht gar
  nicht erst (`Similar` fragt `startPrefsOfRender`, je Darstellung einmal
  geladen), die Schnelleingabe rendert `SimilarHint` nicht (`similar`-Prop
  von `QuickNote`), und `GET /api/aehnliches` antwortet `{ state: "off",
  items: [] }` ohne Suche und ohne Auskunft über die Quelle (Eingaben werden
  weiter geprüft). `findSimilar` selbst und MCP `similar_items` bleiben
  unberührt — ein Assistent fragt ausdrücklich.

## API und MCP

- `GET /api/aehnliches?type=NOTE|FILE|BOOKMARK|DIAGRAM&id=` → `{ state,
  items: [{ type, id, title, href, place, archived, hidden }] }`. Nur
  Web-Sitzung (`requireActor`), zod, Ratenbegrenzung `lookup`, `no-store`;
  bei ausgeschaltetem persönlichem Schalter `state: "off"`.
- MCP `similar_items` (lesen): `type` (`note`, `file`, `link`, `diagram`),
  `id`, `limit` 3 (≤ 10); Titel in der Daten-Markierung,
  `contentIsUntrustedData`; `pending`/`unavailable` als Text.

## Tests

`tests/rag/similar-pick.test.ts` (Schwelle gegen die Messwerte, bester
Wert je Quelle, Ausschlüsse, Archiv hinten), `tests/db/similar.db.test.ts`
(Wortbeutel-Embeddings: Treffer über Arten, nicht indexiert = `pending`,
fremdes Projekt, Topic mit Rolle NONE, API-Key-Scope über MCP, API-Endpunkt
401/404/400 ohne fremde Titel, Verweise in beide Richtungen, Archiv),
`e2e/aehnliches.spec.ts` (echtes Modell: fast doppelte Notizen, fremdes
Thema ohne Abschnitt, Hinweis nach dem Sichern). Schalter:
`tests/db/startansicht.db.test.ts` (Abschnitt und API aus/an),
`e2e/ruhige-startansicht.spec.ts` (Schalter in der Darstellung).
