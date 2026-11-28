# Dateien

**Zweck:** Dateien am Projekt oder an einem Topic ablegen, in Ordnern
ordnen, versionieren, herunterladen, durchsuchen.

**Seiten** (Bausteine in `components/content/files-pages.tsx`)
- `…/dateien[?ordner=a/b]` — Ordnerpfad (Brotkrumen), Unterordner, Dateien
  mit Größe/Version/Indexstatus; „Ordner öffnen“ legt einen (zunächst
  leeren, nur in der Adresse bestehenden) Unterordner an — er entsteht mit
  der ersten Datei. Upload-Feld (`file-upload.tsx`): Auswahl oder Drag &
  Drop, mehrere Dateien nacheinander mit Fortschritt (XHR,
  `upload-client.ts`, auch vom Notiz-Editor genutzt: Anhänge landen dort
  im Ordner „Notizen-Anhänge“ am Ort der Notiz, siehe [notizen.md](notizen.md)).
- `…/dateien/<id>` — Vorschau, Versionen (jede herunterladbar), Ersetzen
  (Drag & Drop/Auswahl → neue Version, Name bleibt), Umbenennen,
  Verschieben (Ordner und/oder Ort im Projekt), Löschen, Indexstatus.
- Vorschau: Text/Markdown/Code serverseitig (erste 512 KB, Kodierung wie bei
  der Indexierung; Quelltext mit shiki-Hervorhebung und Zeilennummern über
  `CodeView` aus dem Git-Bereich, ohne Hervorhebung ab 200 KB/5000 Zeilen;
  Markdown gerendert wie Notizen, mit Mermaid-Diagrammen und hervorgehobenen
  Codeblöcken, sanitisiert), Rasterbilder als `<img>`, PDF im `<iframe>`, sonst keine.

**Route-Handler** (Sitzung; ändernde Anfragen mit Origin-Prüfung)
- `PUT /api/files?projectId=&topicId=&folder=&name=` — Rumpf = Inhalt
  (Datenstrom, kein Multipart). 201 mit `{ id, name, folder, size, version }`,
  413 bei Überschreitung von `MAX_UPLOAD_BYTES`.
- `PUT /api/files/<id>` — neue Version (Rumpf = Inhalt).
- `DELETE /api/files/<id>`.
- `GET /api/files/<id>/content[?version=N][&download=1]` — Auslieferung.

**Sichere Auslieferung:** `inline` nur für Rasterbilder (kein SVG), PDF und
Text — Text, Markdown, Quelltext, HTML und SVG immer als
`text/plain; charset=utf-8`. Alles andere `attachment` als
`application/octet-stream`. Immer `X-Content-Type-Options: nosniff`;
inline zusätzlich eine CSP ohne Skripte/Nachladen (`sandbox`), PDF mit
`frame-ancestors 'self'` (hat Vorrang vor dem globalen
`X-Frame-Options: DENY`, damit die Vorschau eingebettet werden kann).
Der gespeicherte MIME-Typ kommt aus der Endung (`lib/content/mime.ts`);
der Browserwert dient nur als Rückfall.

**Ablage** (`lib/content/storage.ts`): inhaltsadressiert unter
`DATA_DIR/files/<aa>/<sha256>`. Hochladen streamt in `files/tmp/<zufall>`
(SHA-256 und Größe unterwegs, Abbruch über dem Limit), dann atomares
Umbenennen. Pfade entstehen nur aus geprüften Hashes. Hochladen
(Datei an ihren Platz + Zeile anlegen) und Löschen (Verweise zählen +
entfernen) laufen unter einer Advisory-Sperre je Hash. Ein Inhalt
verschwindet erst, wenn weder eine Datei noch eine Version auf ihn zeigt.
Inhalte gelöschter Projekte/Topics (die Kaskade entfernt nur Zeilen) und
liegengebliebene Dateien unter `files/tmp` (älter als 24 h) entfernt der
Aufräumlauf im Worker (`maintenance.cleanup`, siehe [betrieb.md](betrieb.md))
— unter derselben Sperre, nur ab einer Stunde Alter.
Namen/Ordner (`lib/content/names.ts`) sind reine Datenbankwerte: ohne
Schrägstriche/Steuerzeichen, ohne `.`/`..`, Ordner normalisiert (`a/b`).
Je Ort und Ordner ist ein Name eindeutig.

**Dienste** (`lib/content/files.ts`, alle mit `Actor`):

| Funktion | Recht | Hinweis |
|---|---|---|
| `listFiles(actor, { projectId, topicId?, folder? })` | VIEWER | `{ files, folders }`; ohne `folder` alle Dateien des Orts |
| `getFile(actor, fileId)` | VIEWER | inkl. `versions`, `role`, `canEdit` |
| `createFile(actor, { projectId, topicId?, folder?, name, mimeType?, content, maxBytes? })` | EDITOR | `content`: Buffer, Node- oder Web-Stream; Rechte vor dem Lesen |
| `replaceFile(actor, fileId, { content, name?, mimeType?, maxBytes?, baseVersion? })` | EDITOR | neue Version; `baseVersion` veraltet → `ConflictError` (MCP) |
| `renameFile(actor, fileId, name)` | EDITOR | |
| `moveFile(actor, fileId, { folder?, topicId? })` | EDITOR alt + neu | `topicId: null` = ans Projekt |
| `deleteFile(actor, fileId)` | EDITOR | samt Versionen, Chunks, unbenutzten Inhalten |
| `openFileContent(actor, fileId, { version?, range? })` | VIEWER | `{ meta, stream }` |
| `readFileContent(actor, fileId, { version?, maxBytes? })` | VIEWER | `{ meta, content: Buffer, truncated }` |

Audit-Aktionen: `file.create`, `file.replace`, `file.rename`, `file.move`,
`file.delete`. Echtzeit-Ereignisse (in der Transaktion): `file.created`,
`file.updated` (neue Version, umbenannt), `file.moved` (bei Ortswechsel alter
und neuer Ort), `file.deleted`; Liste und Detailseite laden sich daraufhin neu.

**Einstellungen:** `MAX_UPLOAD_BYTES` (Standard 104857600 = 100 MB).
Reverse-Proxy-Limit entsprechend setzen.

**Tests:** `tests/db/content-rag.db.test.ts` (Ablage, Versionen,
Verweiszählung), `tests/rag/search-pure.test.ts` (Namen, Ordner,
Inline-Liste, Content-Disposition), `e2e/inhalte.spec.ts` (u. a. Markdown-Datei mit Mermaid und Hervorhebung).
