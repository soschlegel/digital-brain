# Stichworte

**Zweck:** Schlagworte als echtes Feld an Notizen, Links und Dateien statt
als Text in der Notiz. Ein Stichwort wie „Beikost“ ist über alle Projekte
dasselbe; ein Klick darauf zeigt alles damit, was man lesen darf. Filterbar
in Suche, Listen und MCP.

Code: `lib/tags/` (`normalize.ts` Regeln, `parse.ts` Erkennung im Text,
`service.ts` Dienste, `adopt.ts` Bestand übernehmen), Oberfläche
`components/tags/`, Seiten `app/(app)/stichworte/`, MCP `mcp/tools/tags.ts`.

## Datenmodell

Eine Tabelle **SourceTag** (Migration `20270103100000_stichworte`):
`sourceType` (`NOTE` | `BOOKMARK` | `FILE`, Enum `ChunkSourceType`),
`sourceId`, `key`, `name`, `projectId`, `topicId`, `fromText`, `createdAt`;
Primärschlüssel (Quelle, `key`), Indizes auf `key` und (`projectId`,
`topicId`).

Abweichend vom ersten Entwurf (eigene Tabelle `Tag` mit Namen plus
Zuordnung) gibt es **keine globale Stichwort-Zeile**:

- Ein Stichwort ist sein Vergleichsschlüssel `key`. Das genügt, damit es
  über alle Projekte dasselbe ist.
- Eine globale Zeile mit der „zuerst verwendeten Schreibweise“ würde
  verraten, dass jemand das Stichwort in einem fremden Projekt schon
  benutzt (die eigene Schreibweise würde plötzlich anders angezeigt). Hier
  trägt jede Zuordnung ihre Schreibweise; angezeigt wird die der ältesten
  **sichtbaren** Zuordnung.
- Verwaiste Stichworte gibt es nicht: ohne Zuordnung kein Stichwort.

Die Zeile trägt den **Ort der Quelle** (wie `Chunk`), damit der Lesefilter
aus `lib/access` direkt auf ihr greift. `moveIndex` zieht ihn beim
Verschieben mit (Stichworte bleiben an der Quelle, auch über
Projektgrenzen), `removeIndex` löscht die Zuordnungen beim Löschen der
Quelle, Projekt und Topic löschen per Kaskade. Zuordnungen ohne Quelle
räumt `maintenance.cleanup` ab (Sicherheitsnetz).

## Regeln

- Säubern: Unicode-NFC, führende `#` weg, Leerraum zu einem Leerzeichen,
  getrimmt. Schlüssel = gesäubert und kleingeschrieben.
- Gültig: 1–40 Zeichen, mindestens ein Buchstabe oder eine Ziffer, keine
  Steuerzeichen, Zeilenumbrüche, Kommas, Semikolons oder `#`.
- Höchstens 20 Stichworte je Quelle.
- **Keine neue Inhaltsversion:** Vergeben und Entfernen ändern weder
  `version` noch `updatedAt` der Quelle (wie „Checkliste“); AuditLog
  `tag.add`, `tag.remove`, `tag.set` (MCP), `tag.adopt` (Bestand), dazu ein
  Echtzeit-Ereignis `note.updated`/`bookmark.updated`/`file.updated` mit
  unveränderter Version, damit offene Ansichten neu laden.

## Erkennung im Text

`extractTextTags` (rein, `tests/tags/parse.test.ts`) erkennt in Notizen
(Inhalt) und Links (Beschreibung):

- `#wort`: davor Zeilenanfang, Leerraum, öffnende Klammer, Anführungszeichen,
  Komma oder Semikolon; danach ein Buchstabe; Wort aus Buchstaben, Ziffern,
  `-`, `_` (nicht am Ende). Nicht in Code-Blöcken (umzäunt oder
  eingerückt, dieselbe Regel wie bei den Verweisen: `stripCode`; Eingerücktes
  innerhalb einer Liste ist kein Code), Inline-Code,
  Link-Zielen `](…)`, `<…>`, Adressen; nicht `# Überschrift`, `#123`,
  `seite.html#anker`, `\#wort`, `C#`, Farben mit Ziffer (`#ff0000`); länger
  als 40 Zeichen zählt gar nicht.
- Zeile `Stichworte:` / `Stichwörter:` / `Schlagworte:` / `Schlagwörter:` /
  `Tags:` / `Keywords:` (auch fett, auch als Listenpunkt) unter den ersten
  bzw. letzten drei nicht leeren Zeilen, getrennt durch Komma oder Semikolon.
  Nur wenn **jeder** Eintrag ein gültiges Stichwort aus höchstens vier
  Wörtern ist — sonst ist es ein Satz und die Zeile zählt nicht.

Abgleich beim Speichern (`syncTextTags`, in der Transaktion von Anlegen
bzw. Speichern): Neu erkannte kommen mit `fromText = true` hinzu (solange
Platz ist). Aus dem Text erkannte, die dort nicht mehr stehen, gehen
wieder. **Von Hand vergebene bleiben immer.** Abweichung vom Entwurf („nie
entfernen“): Der Editor speichert automatisch nach 2 s Pause; ohne Abgleich
blieben Zwischenstände wie „#Beik“ als Stichwort hängen. Das Merkmal
`fromText` schützt die von Hand vergebenen. Wer ein aus dem Text erkanntes
Stichwort von Hand vergibt, macht es zu einem von Hand vergebenen.

**Bestand:** kein Massenlauf beim Update. Vorhandene `#wort` werden beim
nächsten Speichern erkannt; zusätzlich gibt es in den Projekt-Einstellungen
(Profil) den Knopf **Stichworte aus dem Text übernehmen** (`adoptTextTags`):
nur Projektverwaltung (`requireProjectManager`, nicht im Archiv), nur
lesbare Notizen und Links des Projekts, höchstens 5000 je Art, in Blöcken
zu 100 je Transaktion, ein Audit-Eintrag mit den Zahlen. Begründung: Der
Eigentümer entscheidet je Projekt; ein Lauf beim Update hätte ungefragt
fremde Projekte verändert.

## Rechte

Alle Entscheidungen über `lib/access`:

- Lesen der Stichworte einer Quelle: VIEWER am Ort (`requireContentRole`).
- Vergeben/Entfernen: EDITOR, im archivierten Projekt gesperrt
  (`ArchivedProjectError`).
- **Nicht durchsickern:** Jede Liste, Zählung und Vorschlagsliste
  (`listVisibleTags`, `getVisibleTag`, `listTaggedSources`, Schnellwechsler,
  `/api/stichworte`, MCP `list_tags`/`list_tagged`) filtert die
  Zuordnungen mit `readableScope`/`readableWhere` im SQL — Namen und
  Anzahlen aus fremden, privaten oder gesperrten Orten erscheinen nie, auch
  nicht über Key-Scopes. `listTaggedSources` filtert zusätzlich die Quellen
  selbst. Die Stichwort-Seite sagt bei unsichtbaren Stichworten nur „nichts
  gefunden“.
- Stichwort-Filter in Listen (`taggedIdsWhere`) liefern nur Ids, die mit
  dem Ortsfilter der Liste (`readableWhereAtPlaces`) geschnitten werden.

## Oberfläche

- **Etiketten** (`TagEditor`): Notiz unter dem Titel (am Handy unter dem
  Text, per `order`), Link unter der Beschreibung, Datei unter dem Namen.
  Mit Schreibrecht „+ Stichwort“: Auswahl mit den häufigsten sichtbaren
  Stichworten zum Antippen, Eingabefeld mit Vorschlägen
  (`/api/stichworte?q=`, Ratenbegrenzung `lookup`); Fokus nach
  `focusSearchOrList` — am Handy kommt die Tastatur erst mit dem Tipp ins
  Feld. „×“ entfernt. Im Archiv nur die Etiketten.
- **Listen:** Notizen (auch die Notizen-Ansicht, dort als Text ohne Link im
  Link), Links und Dateien zeigen die Stichworte dezent (höchstens 3–5, Rest
  als „+n“).
- **`/stichworte`:** alle sichtbaren Stichworte mit Anzahl, Filter, sortiert
  nach Häufigkeit oder Name. Kein Punkt in der Hauptnavigation; erreichbar
  aus der Suche („Stichworte ansehen“) und dem Schnellwechsler (Seite
  „Stichworte“ und Treffer je Stichwort).
- **`/stichworte/<key>`:** Notizen, Links und Dateien über alle lesbaren
  Orte, neueste Änderung zuerst, mit Ort, Art-Filter, Seiten zu 100,
  „Darin suchen“.
- **Suche:** Parameter `stichwort=` filtert im SQL beider Abfragen (je
  Stichwort ein `EXISTS` auf SourceTag an derselben Quelle) — der
  Rechtefilter der Chunks bleibt. Ein Suchtext, der genau einem sichtbaren
  Stichwort entspricht, bekommt oben einen Hinweis auf dessen Seite. Auch die
  KI-Antwort der Suche bekommt den Filter.

## Suchindex

Stichworte gehen **nicht** in die Chunks. Gründe: Jede Stichwort-Änderung
müsste die Quelle neu indexieren (Einbettung aller Abschnitte), und der
Volltext findet `#wort` im Text ohnehin. Gefunden wird über den Filter, die
Stichwort-Seite und den Hinweis in der Suche.

## MCP

- `list_tags` (lesen): sichtbare Stichworte mit Anzahl, optional `query`,
  `project`; Namen in einer Daten-Markierung.
- `list_tagged` (lesen): alles mit ALLEN genannten Stichworten über alle
  lesbaren Orte, optional `types`, geblättert.
- `search`, `list_notes`, `list_links`, `list_files`: Filter `tags` (UND).
- `get_note`, `get_link`, `get_file` und die Listen liefern `tags`
  (Name, `fromText`); im Text als JSON-Strings.
- `create_note`, `create_link`, `upload_file`: `tags` setzen.
- `update_note`, `update_link`: `tags` (ganze Liste ersetzen) **oder**
  `add_tags`/`remove_tags`. Keine neue Version; `base_version` muss trotzdem
  stimmen (Konflikt sonst).
- `update_tags` (schreiben): Stichworte einer Notiz, eines Links oder einer
  Datei ändern — der Weg für Dateien; ohne `base_version`.

## Export

Notizen: Kopfzeile `tags: ["…"]` (nur wenn vorhanden — Exporte ohne
Stichworte bleiben Byte für Byte gleich). Links: `links.json` mit `tags`,
`links.md` mit „Stichworte: …“. Dateien: `dateien.json` je Ort (nur Dateien
mit Stichworten). Die Sicherung nach GitHub nutzt dieselbe Eintragsliste.

## Tests

- `tests/tags/parse.test.ts`: Regeln und Erkennung mit Grenzfällen.
- `tests/db/tags.db.test.ts`: Vergeben ohne Version, Audit, Regeln, Rechte
  (VIEWER, Archiv, unsichtbar), **Nicht-Durchsickern** (Topic gesperrt,
  privates Projekt, Admin, Fremde, Schreibweise, Schnellwechsler, MCP mit
  Topic-Key), Verschieben/Löschen/Kaskade/Aufräumen, `#wort` mit
  Zwischenständen, Bestand, Listen- und Suchfilter, MCP-Schreiben, Export.
- `e2e/stichworte.spec.ts`: Etikett vergeben, Stichwort-Seite, Suche mit
  Filter, am Handy ohne Tastatur.
