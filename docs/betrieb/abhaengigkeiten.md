# Abhängigkeiten und Sicherheitsmeldungen

Lagebild für den Betreiber: welche Meldungen von `npm audit` die laufende
App betreffen und wie sie behoben sind. Grundsatz: **Stabilität vor
Aktualität** — erst Patch/Minor, dann gezielte `overrides` für transitive
Pakete (nur, wenn die neue Version zur Elternbibliothek passt), erst dann ein
Major-Sprung.

## Stand 2026-11-28 (Paket „Abhängigkeiten und Teststabilität“, #18)

Ausgangslage: 18 Funde (2 low, 2 moderate, 14 high), alle transitiv.

| Fund | Kette | Betrifft die laufende App? | Maßnahme |
|---|---|---|---|
| `postcss` ≤ 8.5.22 (XSS beim Stringify, Lesen von `.map`-Dateien über `sourceMappingURL`) | `next` 15 → `postcss` 8.4.31 | Nein: PostCSS verarbeitet nur beim `next build` die eigenen Stylesheets; zur Laufzeit keine Nutzereingaben. | zuerst `overrides`: `next` → `postcss` ^8.5.34 (Minor, gleiche API); mit Next.js 16 entfallen (bringt selbst `postcss` 8.5.23 mit) |
| `effect` ≤ 3.22.0 (ReDoS in `Schema.TemplateLiteral`) | `prisma` (CLI) → `@prisma/config` | Nein: nur die Prisma-CLI (Konfiguration laden beim `migrate deploy`), keine Nutzereingaben. Auch Prisma 7.10 bringt noch `effect` 3.20 mit — der von npm vorgeschlagene Sprung auf Prisma 7 hilft hier nicht. | `overrides`: `effect` ^3.22.5 (Minor) |
| `deepmerge-ts` < 8 (Stapelüberlauf bei rekursiven Objekten) | `prisma` (CLI) → `@prisma/config` | Nein: wie oben, nur die eigene Konfiguration. | `overrides`: `deepmerge-ts` ^8.0.2 (Major; `@prisma/config` 7 nutzt dieselbe Version und dieselbe Funktion `deepmerge`) |
| `lodash-es` ≤ 4.17.23 (Code-Injektion über `_.template`, Prototype Pollution in `_.unset`/`_.omit`) — dazu `chevrotain`, `@chevrotain/*`, `chevrotain-allstar`, `langium`, `@mermaid-js/parser` ≤ 0.6.3, die nur deswegen gemeldet werden | `@excalidraw/excalidraw` → `@excalidraw/mermaid-to-excalidraw` → Mermaid-Parser; `mermaid` → `dagre-d3-es` | Nur im Browser (Grafik-Editor, „Mermaid zu Excalidraw“, Mermaid-Darstellung); der Server führt den Code nicht aus. `_.template` wird dort nicht mit Fremddaten aufgerufen. | `overrides`: `lodash-es` ^4.18.1 (Minor) |
| `nanoid` 3.3.3 und 4.0.2 (vorhersagbar/Endlosschleife bei ungültiger Länge) | `@excalidraw/excalidraw` (3.3.3), `@excalidraw/mermaid-to-excalidraw` (4.0.2) | Nur im Browser; beide rufen `nanoid()` ohne Längenangabe auf — die Fehler treten nur mit ungültiger Länge auf. | `overrides`: Excalidraw → `nanoid` ^3.3.20 (Patch), mermaid-to-excalidraw → `nanoid` ^5.1.16 (Major; dieselbe Funktion `nanoid()`, ESM wie 4.x) |
| `katex` < 0.18.2 (Umgehen der `trust`-Einschränkung bei bestehender Prototype Pollution) und `mermaid` 11, das nur deswegen gemeldet wird | `@excalidraw/mermaid-to-excalidraw` → `mermaid` 11 → `katex` 0.16 | Nur im Browser, und nur zusammen mit einer anderen Prototype Pollution. | `overrides`: `katex` ^0.18.10 (dieselbe Version wie im eigenen `mermaid` 12; Brüche von 0.17/0.18 betreffen nur interne APIs und CSS-Klassen) |
| `@excalidraw/excalidraw`, `@excalidraw/mermaid-to-excalidraw`, `next`, `prisma`, `@prisma/config` | Elternpakete der Funde oben | — | durch die Maßnahmen oben erledigt; `npm audit fix --force` hätte Excalidraw auf 0.17 **zurückgestuft** — bewusst nicht |

### Major-Updates

- **Next.js 16** (mit `eslint-config-next` 16): umgesetzt. Bundler ist jetzt
  Turbopack (Standard), `middleware.ts` heißt `proxy.ts`. Details in
  [../komponenten/betrieb.md](../komponenten/betrieb.md) und
  [../komponenten/sicherheit.md](../komponenten/sicherheit.md).
- **Prisma 7: umgestellt (Stand 2026-12-09, Issue #55, Prisma 7.10.1).**
  Der erste Versuch (28.11.) war zurückgestellt worden, weil
  `tests/db/realtime.db.test.ts` in 7 von 10 Läufen fehlschlug. Ursache
  (belegt): Der Echtzeit-Hub bestimmte Empfänger und Rechte je Ereignis
  für sich asynchron und stellte zu, sobald seine Prüfung fertig war — ein
  schnell geprüftes Ereignis (Cache-Treffer, nutzerbezogen) überholte ein
  langsames (Ort über die RAG-Registry, Datenbankabfrage). Das war schon mit
  Prisma 6 möglich; der Pool von `pg` beantwortet parallele Abfragen nur
  häufiger in anderer Reihenfolge. Der neue Lasttest
  `tests/db/realtime-order.db.test.ts` (630 gemischte Ereignisse ohne
  Rechte-Cache) schlug **auch mit Prisma 6** in 10 von 10 Läufen fehl.
  Behoben im Hub (Zustellung in Meldereihenfolge, siehe
  [../komponenten/server-worker-ereignisse.md](../komponenten/server-worker-ereignisse.md)):
  danach mit Prisma 6 und 7 je 10 von 10 grün, `realtime.db.test.ts` mit
  Prisma 7 10 von 10 (ohne die Korrektur 5 von 10).
  Umstellung: Treiber-Adapter `@prisma/adapter-pg` (Pool wie Prisma 6:
  2·CPU+1 Verbindungen, 10 s Wartezeit), Generator `prisma-client` mit
  Ausgabe nach `lib/generated/prisma` (nicht eingecheckt, `prisma generate`
  beim Build), `prisma.config.ts` statt `url` im Schema und
  `package.json#prisma`, Entrypoint mit `--config` statt `--schema`,
  `seed-admin` gebündelt. Schema und Migrationen unverändert;
  `migrate deploy` auf einer Prisma-6-Datenbank ohne neue Migration,
  `migrate diff` leer. 84 zusätzliche Pakete im Lockfile, `npm audit`:
  0 Funde. Die `overrides` für `effect`/`deepmerge-ts` bleiben (Prisma 7.10
  bringt weiter `effect` 3.20 mit).
  Leistung (grob, Testdatenbank, Mittel je Aufruf, Prisma 6 → 7):
  `findUnique` 0,75 → 0,62 ms, 50 Notizen mit Relationen 4,0 → 2,1 ms,
  interaktive Transaktion 2,4–3,8 → 2,0 ms, Suche (Volltext + Vektor)
  7,9 → 5,2 ms, 50 parallele Abfragen 3,4 → 1,5 ms; Vitest gesamt
  256 → 241 s. Keine Verschlechterung gefunden.
- **React-Compiler-Regeln** aus `eslint-plugin-react-hooks` 7
  (`set-state-in-effect`, `refs`, `immutability`; dazu `rules-of-hooks` für
  die E2E-Specs) sind wieder eingeschaltet (2026-12-09, Issue #55). Funde:
  12, 26 (davon 23 Fehlalarme durch die Prop `ref` für den Git-Stand, jetzt
  `gitRef`), 3 und 0 — alle ohne sichtbare Änderung behoben, keine
  Ausnahme an einer Zeile nötig.

Bewusst **nicht** aktualisiert (kein Sicherheitsgewinn, hohes Risiko):
`tailwindcss` 4 (neue Konfiguration, CSS-Umbau), `typescript` 7, `eslint`
10, `@types/node` 26 (das Image läuft auf Node 22). Excalidraw bleibt 0.18.

## Neu 2026-12-11: Tesseract und pdftoppm im Image (Texterkennung, Issue #61)

Keine npm-Pakete, sondern Debian-12-Pakete im Laufzeit-Image
([../komponenten/erstauswertung.md](../komponenten/erstauswertung.md)):
**tesseract-ocr** (Apache-2.0) mit den Sprachdaten **tesseract-ocr-deu**
und **tesseract-ocr-eng** (je wenige MB; größere Modelle gehören nicht ins
Image) und **poppler-utils** (GPL, nur das Programm `pdftoppm` wird
genutzt) zum Rastern gescannter PDF-Seiten. Sicherheits-Updates kommen mit
jedem neuen Image-Bau über `apt-get`. Beide lesen nicht vertrauenswürdige
Dateien — deshalb nur als Kindprozess mit fester Argumentliste, nur Pfade
im Datenordner, ein Thread (`OMP_THREAD_LIMIT=1`), Zeitlimit je Seite und
Datei, niedrige Priorität und ohne Geheimnisse in der Umgebung. `npm audit`
erfasst beide nicht. Zuwachs der Image-Größe (gemessen 09.12.2026,
`docker build --target runner`, linux/amd64): von 2 311 915 881 auf
2 350 816 466 Byte, also rund **+39 MB**; davon die Sprachdaten 16 MB.
Mit Prisma 7 (gemessen am selben Tag): 2 408 817 002 Byte, rund **+58 MB**.

## Neu 2026-12-08: ffmpeg und whisper.cpp im Image (Transkription, Issue #95)

Keine npm-Pakete, sondern Programme im Laufzeit-Image
([transkription.md](transkription.md)): **ffmpeg/ffprobe** aus den
Debian-12-Paketquellen des Basis-Images (gemessen 5.1.9; Sicherheits-
Updates kommen mit jedem neuen Image-Bau über `apt-get`), **whisper.cpp
v1.9.6** (MIT) aus dem Quelltext, Version fest im Dockerfile
(`WHISPER_CPP_VERSION`). Beide verarbeiten nicht vertrauenswürdige
Aufnahmen — deshalb nur als Kindprozess mit fester Argumentliste, ohne
Netz (`-protocol_whitelist file`), nur Audio-/Video-Container
(`-format_whitelist`), Zeitlimit, niedrige Priorität und ohne Geheimnisse
in der Umgebung. whisper.cpp bei neuen Versionen anheben (Releases auf
github.com/ggml-org/whisper.cpp); `npm audit` erfasst beide nicht.

## Neu 2026-11-29: `pdfjs-dist` (PDF-Betrachter, Issue #42)

- `pdfjs-dist` ^6.5.438 (Mozilla pdf.js, Apache-2.0) — einzige neue
  Abhängigkeit des Pakets. `npm audit` danach: 0 Funde. Die optionale
  Abhängigkeit `@napi-rs/canvas` (nur für Node) war über `unpdf` schon
  installiert; keine neuen Installationsskripte (`allowScripts` unverändert).
- `unpdf` (Textauszug im Worker) bringt zwar einen pdf.js-Build mit, aber
  nur die „serverless“-Fassung ohne getrennten Worker (liefe im Browser im
  Hauptfaden und fröre bei großen PDFs die Seite ein) und ohne Textebene —
  deshalb `pdfjs-dist` für den Browser.
- Im Browser nur per dynamischem Import (eigener Chunk, ~440 KB roh /
  ~130 KB gzip); Worker (1,3 MB), CMaps, Schriften, WebAssembly kommen zur
  Laufzeit über `/api/pdfjs/<version>/…` aus `node_modules` — das Image
  enthält `node_modules` schon vollständig, das `Dockerfile` braucht
  keine neue Kopierzeile.
- Update-Hinweis: Worker und Bibliothek müssen dieselbe Version haben; die
  Route prüft das über die Adresse. pdf.js 6 enthält kein `eval` mehr.

## Neu 2026-12-07: `imapflow` und `mailparser` (Posteingang)

- `imapflow` 2.12 (MIT) ist der IMAP-Client des Posteingangs
  (`lib/mail/imap.ts`), `mailparser` 3.15 (MIT) zerlegt Mails (MIME,
  Zeichensätze, kodierte Kopfzeilen, Anhänge; `lib/mail/parse.ts`). Beide vom
  Autor von Nodemailer/EmailEngine, laufend gepflegt (Releases im November
  bzw. Dezember 2026), eigene Typen. Transitiv u. a. `pino` (Logger von
  imapflow — in der App abgeschaltet), `socks` (Proxy, ungenutzt), `libmime`,
  `libqp`, `libbase64`, `iconv-lite`, `encoding-japanese`, `nodemailer`
  (MIT-0), `html-to-text`/`selderee` (in der App abgeschaltet), `linkify-it`,
  `tlds`, `he`, `@zone-eu/mailsplit` (MIT oder EUPL — genutzt unter MIT). Alle
  Lizenzen MIT/MIT-0/BSD und damit passend zu PolyForm Noncommercial. Keine
  Installationsskripte (`allowScripts` unverändert). `npm audit`: keine neuen
  Funde (die beiden vorhandenen, `cross-spawn` und `minimatch`, betreffen nur
  Werkzeuge).
- Warum kein eigener IMAP-Client: Literale, Zeichensätze, Modified-UTF-7,
  STARTTLS-Fallen (Injektion vor dem Handshake) — imapflow behandelt das
  geprüft. Die App nutzt nur Anmeldung, `LIST`, `EXAMINE` und `FETCH` mit PEEK.
- Nur Server (Web-Prozess); zur Laufzeit aus `node_modules` geladen
  (`scripts/build-server.mjs` bündelt Pakete nicht).

## Neu 2026-11-29: `htmlparser2` (Abruf von Link-Zielseiten, Issue #52)

- `htmlparser2` ^12.0.0 (MIT, Projekt `fb55`) liest das HTML abgerufener
  Zielseiten im **Worker** (`lib/bookmarks/page-text.ts`). Bringt vier
  kleine Pakete desselben Projekts mit (`domhandler`, `domutils`,
  `domelementtype`, `entities`), keine Installationsskripte
  (`allowScripts` unverändert). `npm audit` danach: 0 Funde.
- Warum kein eigener Auszug: fremdes HTML ist oft kaputt (offene Tags,
  `</script>` in Zeichenketten, Entities); der Parser ist dafür gebaut und
  wird u. a. von `cheerio` genutzt. Er führt nichts aus und lädt nichts nach.
- Nur ESM; Server und Worker laden ihn zur Laufzeit aus `node_modules`
  (`scripts/build-server.mjs` bündelt Pakete nicht) — das `Dockerfile`
  bleibt unverändert.

## Neu 2026-11-29: `web-push` (Erinnerungen, Issue #51)

- `web-push` 4.0.0 (MPL-2.0, Projekt `web-push-libs`, gepflegt; 4.0.0 vom
  November 2026) für Verschlüsselung (`aes128gcm`, RFC 8291) und
  VAPID-Signatur (RFC 8292) der Push-Mitteilungen. Bringt `http_ece`
  (Referenzumsetzung des RFC-Autors), `jws`, `asn1.js` und
  `https-proxy-agent` mit — keine Installationsskripte (`allowScripts`
  unverändert). `npm audit` danach: 0 Funde.
- Genutzt wird nur `generateRequestDetails` (Kopfzeilen und verschlüsselter
  Rumpf). Den Versand macht die App selbst mit `fetch` (feste Host-Liste,
  keine Weiterleitungen, Zeitlimit) — die Proxy-Unterstützung der Bibliothek
  bleibt ungenutzt.
- Warum keine Eigenumsetzung mit `node:crypto`: Fehler in der Kryptografie
  fallen erst am echten Gerät auf. Die Tests entschlüsseln trotzdem
  unabhängig mit einer eigenen RFC-8291-Umsetzung im Schein-Push-Dienst
  (`scripts/push-fake.mjs`).
- Keine eigenen Typen (`@types/web-push` beschreibt 3.x): kleine Deklaration
  in `lib/push/web-push.d.ts`. Nur ESM; Server und Worker laden das Paket zur
  Laufzeit aus `node_modules`.

## Neu 2026-11-29: `yazl` (Export als ZIP, Issue #53)

- `yazl` 3.3.1 (MIT, Josh Wolfe — auch Autor von `yauzl`) erzeugt das ZIP
  des Exports als Stream (`lib/export/archive.ts`). Eine Abhängigkeit
  (`buffer-crc32`), keine Installationsskripte (`allowScripts` unverändert).
  `npm audit` danach: 0 Funde.
- Warum diese: ZIP64 automatisch (über 4 GB bzw. 65 535 Einträge), UTF-8-Namen
  mit gesetztem Kennzeichen, je Eintrag speichern oder komprimieren (zlib als
  Stream, blockiert nicht), Einträge erst bei Bedarf öffnen
  (`addReadStreamLazy`). `jszip` (über `mammoth` schon da) baut das Archiv im
  Speicher; `archiver` bringt deutlich mehr Pakete mit; `fflate` kann kein
  ZIP64.
- Nur für Tests (devDependencies): `yauzl` 3.4.0 (entpackt das ZIP im
  Prozess, mit `strictFileNames` als zweiter Prüfung gegen „Zip Slip“),
  `@types/yazl`, `@types/yauzl`.
- CommonJS; Server lädt das Paket zur Laufzeit aus `node_modules` — das
  `Dockerfile` bleibt unverändert.

Prüfen: `npm audit` (Ziel: 0 Funde), `npm outdated` (nur die bewusst
ausgelassenen Major-Versionen bleiben).
