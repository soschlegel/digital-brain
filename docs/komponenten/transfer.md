# Transfer

**Zweck:** Dateien und Texte zwischen den eigenen Geräten weitergeben — auf
Gerät A ablegen, auf Gerät B erscheint der Eintrag ohne Neuladen und lässt
sich dort herunterladen, kopieren, aus dem Browser herausziehen oder in ein
Projekt/Topic übernehmen. Kein P2P: alles läuft über den Server, die
Benachrichtigung über den Echtzeitkanal (siehe
[server-worker-ereignisse.md](server-worker-ereignisse.md)).

## Seite `/transfer`
- Ablagefläche: Dateien per Drag & Drop (mehrere) oder Auswahl, Text in
  das Textfeld (Strg+Enter legt ab) oder irgendwo auf der Seite einfügen
  (Strg+V; Bilder aus der Zwischenablage werden zu `bild-<zeit>.png`).
  Im Textfeld bleibt Einfügen normales Einfügen, Dateien aus der
  Zwischenablage werden aber immer hochgeladen. Upload als Datenstrom
  (`PUT`) mit Fortschritt je Datei.
- Liste der eigenen Einträge (neueste zuerst): Zeitpunkt, Herkunftsgerät
  („Windows · Chrome“, grob aus dem User-Agent — gespeichert wird nur diese
  Kurzform), Restlaufzeit, Bildvorschau für Rasterbilder. Einträge anderer
  Geräte bekommen kurz eine dezente Hervorhebung („neu“).
- PDFs: **Ansehen** klappt den PDF-Betrachter der App auf (siehe
  [dateien.md](dateien.md), „PDF-Betrachter“; ohne Range, die Route lädt ganz).
- Je Eintrag: Kopieren (Text), Herunterladen, **Herausziehen** (Griff ⠿
  bzw. Dateiname): Chromium übernimmt Dateien per `DownloadURL`
  (`mime:name:url` auf die Download-Adresse) auf den Desktop oder in andere
  Programme, Texte als `text/plain`; wo der Browser das nicht kann (Firefox,
  Safari, Mobilgeräte), bleibt der Download-Knopf. Verlängern (Frist neu ab
  jetzt), In Projekt übernehmen (nur Ziele mit Schreibrecht; Text als Notiz
  oder Textdatei, eine reine Adresse als Link statt als Notiz, Datei als Datei; optional danach entfernen), Löschen,
  Alle löschen.
- Links in Texten sind klickbar, aber nur `http`/`https`
  (`lib/drops/links.ts`), mit `target="_blank" rel="noopener noreferrer"`.
  Text wird nie als HTML eingesetzt.
- Verbindungsstatus sichtbar (`Live verbunden` / `Verbinde…` / `Getrennt`).
  Nach jedem (Wieder-)Verbinden lädt die Seite den ganzen Stand neu
  (`GET /api/drops`), damit nichts Verpasstes fehlt.
- Mobil: große Knöpfe, Dateiauswahl statt Drag & Drop — Teilen vom Handy zum
  PC ist der Hauptfall. Auf Touch-Geräten zusätzlich „Foto aufnehmen“
  (Kamera-App über `<input capture>`) und „Einfügen“ (Zwischenablage per
  Knopf); kein Ziehgriff. Aus dem Android-Teilen-Menü kommen Einträge über
  das Teilen-Ziel der installierten App ([mobil-pwa.md](mobil-pwa.md)).

## Dienste (`lib/drops/service.ts`)
Alle mit Akteur; ein Eintrag gehört genau einem Nutzer. Fremde und
abgelaufene Einträge antworten wie nicht vorhandene (`NotFoundError`).
Für den MCP-Server (Einträge anlegen/lesen) sind das die Schnittstellen:

| Funktion | Zweck |
|---|---|
| `createTextDrop(actor, { text, deviceLabel? })` → `DropSummary` | Text ablegen (≤ 200 000 Zeichen, nicht leer, `\r\n` → `\n`) |
| `createFileDrop(actor, { name, mimeType?, content: Buffer \| Readable \| ReadableStream, deviceLabel? })` → `DropSummary` | Datei ablegen (Stream, Limit `MAX_DROP_BYTES`, Kontingent) |
| `listDrops(actor)` → `DropSummary[]` | eigene, nicht abgelaufene Einträge, neueste zuerst |
| `getDrop(actor, id)` → `DropSummary` | ein Eintrag |
| `getDropUsage(actor)` → `{ count, bytes, maxCount, maxBytes, maxFileBytes }` | Kontingent |
| `openDropContent(actor, id)` → `{ meta, stream }` | Inhalt als Stream (Text als `text-<datum>.txt`) |
| `readDropContent(actor, id, { maxBytes? })` → `{ meta, content: Buffer, truncated }` | Inhalt als Buffer (MCP) |
| `extendDrop(actor, id)` | Ablauf neu ab jetzt („behalten“) |
| `deleteDrop(actor, id)`, `deleteAllDrops(actor)` → Anzahl | löschen samt Datei |
| `importDrop(actor, id, { projectId, topicId?, folder?, as?: "note" \| "file", name?, title?, deleteAfter? })` → `{ kind: "note" \| "link" \| "file", id, projectId, topicId, deleted, duplicate? }` | in Projekt/Topic übernehmen |
| `purgeExpiredDrops(now?)`, `runDropCleanup({ jobId? })` | Aufräumen (Worker) |

`DropSummary` = `{ id, kind: "TEXT" | "FILE", text, fileName, mimeType,
size, deviceLabel, createdAt, expiresAt }` (ohne Speicherschlüssel).
`DropQuotaError` (409 zu viele Einträge, 413 zu viele Bytes),
`UploadTooLargeError` (413). API-Keys dürfen die Dienste nur nach ihrem
eigenen Transfer-Recht nutzen (lib/access, `requireTransferAccess` in jedem
Dienst): ablegen ab „ablegen“, lesen nur „lesen und ablegen“, verlängern,
löschen und übernehmen nur über die Web-Sitzung (AccessDeniedError). Siehe
[mcp.md](mcp.md#transfer).

**Übernahme:** Rechte prüfen `createFile`, `createNote` bzw. `createBookmark` über
`lib/access` (EDITOR am Ziel) — ohne Recht bleibt der Eintrag unverändert.
Text wird standardmäßig Notiz (Titel = erste Zeile ohne `#`, höchstens 80
Zeichen), mit `as: "file"` eine Datei (`text-<datum>.txt` oder eigener
Name). Besteht der Text nur aus einer http(s)-Adresse (`singleUrlIn`, wie im
Schnelleingang), entsteht statt der Notiz ein Link; ist die Adresse am Ziel
schon gespeichert, zeigt das Ergebnis auf den vorhandenen (`duplicate`).
Dateien behalten Namen und Typ; ihr Größenlimit ist
`max(MAX_UPLOAD_BYTES, Größe des Eintrags)`.

## Ablage und Ablauf
- Text in der Spalte `Drop.text`; Dateien unter `DATA_DIR/drops/<schlüssel>`
  (32 Hex-Zeichen Zufall, nie der Dateiname). Geschrieben wird gestreamt
  über `stageBlob` (temporär unter `files/tmp`, Größenlimit mit Abbruch),
  dann umbenannt.
- Kontingent unter einer Advisory-Sperre je Nutzer (kein Wettlauf
  paralleler Uploads); vorab grob, nach dem Upload verbindlich.
- Frist `DROP_TTL_HOURS` (Standard 24). Abgelaufene Einträge sind sofort
  unsichtbar; der Worker-Job `drops.cleanup` löscht sie samt Datei und
  meldet `drop.deleted`. Der Job wird beim Anlegen eingeplant (`runAt` =
  Ablauf, dedupeKey `drops:cleanup`, ein früherer Termin gewinnt) und plant
  sich nach jedem Lauf zum nächsten Ablauf neu. Fehlt ein offener Job (z. B.
  nach endgültigem Scheitern), stellt die Wiederholungsplanung des Workers
  spätestens eine Stunde nach dem letzten Lauf einen ein
  ([server-worker-ereignisse.md](server-worker-ereignisse.md)). Dateien
  unter `drops/` ohne Zeile entfernt der Aufräumlauf (`maintenance.cleanup`).

## Grenzen (Umgebung)
| Variable | Standard |
|---|---|
| `DROP_TTL_HOURS` | 24 |
| `MAX_DROP_BYTES` | = `MAX_UPLOAD_BYTES` (100 MB) |
| `MAX_DROPS_PER_USER` | 200 |
| `MAX_DROP_TOTAL_BYTES` | 2 GB |

## Route-Handler
- `GET /api/drops` (Liste + Kontingent), `POST /api/drops` (`{ text }`,
  Rumpf ≤ 1 MB), `PUT /api/drops?name=…` (Datei, Rumpf = Inhalt),
  `DELETE /api/drops` (alle).
- `GET|PATCH|DELETE /api/drops/<id>` (`PATCH { action: "extend" }`).
- `GET /api/drops/<id>/content[?download=1]` — Auslieferung wie bei Dateien:
  inline nur Rasterbilder, PDF und Text (immer `text/plain`, auch HTML/SVG),
  sonst `attachment` als `application/octet-stream`, immer `nosniff`, CSP
  für Inline-Antworten.
- `POST /api/drops/<id>/import`.
- Ändernde Anfragen brauchen den eigenen `Origin` ([http.md](http.md)); das
  Herkunftsgerät leitet der Handler aus dem User-Agent ab.

## Ereignisse
`drop.created` `{ userId, dropId }`, `drop.updated` `{ userId, dropId }`,
`drop.deleted` `{ userId, dropIds }` — in der Transaktion der Änderung
veröffentlicht, nur an die Verbindungen dieses Nutzers verteilt. Nie Inhalte.
AuditLog: `drop.create`, `drop.delete`, `drop.delete_all`, `drop.import`
(Ablauf und Verlängern nicht).

## Tests
`tests/db/drops.db.test.ts` (Besitzer-Isolation, Datei-Ablage, Limits,
Kontingent, Ablauf/Aufräumen, Übernahme mit/ohne Recht, Adresse als Link, Ereignisse),
`tests/misc/transfer-pure.test.ts` (Gerät, Links, Titel),
`e2e/transfer.spec.ts` (zwei Browser-Kontexte desselben Nutzers: Text und
Datei per Drag & Drop erscheinen ohne Neuladen, Download identisch, Löschen
verschwindet überall, Einfügen, Übernahme in ein Topic, anderer Nutzer
sieht nichts, HTML nie als HTML, fremder Origin 403). Das echte Herausziehen
auf den Desktop lässt sich headless nicht prüfen; geprüft wird, dass
`dragstart` `DownloadURL` bzw. `text/plain` richtig setzt und die Adresse
den Inhalt als Anhang liefert.
