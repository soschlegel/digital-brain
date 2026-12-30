# HTTP-Eingänge: Herkunftsprüfung und gemeinsame Helfer

**Zweck:** Eine Regel, wann eine Anfrage wegen ihrer Herkunft abgelehnt wird
(Schutz vor Cross-Site-Anfragen, CSRF), und ein Ort (`lib/http/`) für das,
was Route-Handler gemeinsam brauchen. Rechte entscheidet weiterhin nur
`lib/access` ([rechte.md](rechte.md)).

## Helfer (`lib/http/`)

| Datei | Inhalt |
|---|---|
| `origin.ts` | Herkunftsregeln (unten). Ohne `next/*`, auch für den WebSocket |
| `body.ts` | `readJsonLimited`, `readBodyLimited`: Rumpf mit harter Grenze lesen, auch ohne `Content-Length` (413; leer oder kaputtes JSON 400). `declaresMoreThan`: frühe Absage nach angekündigter Größe, für Datenströme |
| `response.ts` | `apiError`: Fehler → `{ "error": "<Meldung>" }` mit `Cache-Control: no-store`. Fehlerklassen aus `lib/errors.ts` mit ihrem Status (400, 401, 403, 404, 409, 413, 415, 429), zod → 400, alles andere → 500 ohne Einzelheiten (Log `[api]`). `jsonError` für feste Meldungen |
| `params.ts` | `parseByteRange` (`Range`), `intParam` |
| `relative-redirect.ts`, `content-length.ts` | Weiterleitungen hinter dem Proxy ([anmeldung.md](anmeldung.md)), Länge von Downloads ([dateien.md](dateien.md)) |

Muster eines ändernden Handlers: im `try` **zuerst** `assertSameOrigin(req)`
(mit JSON-Rumpf besser `assertSameOriginJson(req)`), dann `requireActor()`,
Ratenbegrenzung, Rumpf begrenzt lesen und mit zod prüfen, Dienst rufen; im
`catch` `return apiError(err)`.

## Grundregel

Eine Anfrage, die **mit dem Sitzungs-Cookie etwas ändert**, braucht einen
`Origin` der eigenen Adresse. Fremd, `null` oder **fehlend** → 403, noch vor
der Prüfung der Sitzung. Browser schicken ihn bei `fetch`/XHR mit POST, PUT,
PATCH und DELETE immer mit; ein Skript mit kopiertem Cookie muss ihn selbst
setzen. Die Regel ergänzt `SameSite=Lax` (das andere Subdomains derselben
Site nicht abhält).

Eigene Adresse = angefragter Host: erster Eintrag von `X-Forwarded-Host`,
sonst `Host` — derselbe Vergleich wie bei den Server Actions von Next.js.
Standardport und Großschreibung sind egal, das Protokoll zählt nicht (der
Proxy spricht intern http). Deshalb muss der Proxy den Host erhalten
([../betrieb/reverse-proxy.md](../betrieb/reverse-proxy.md)).

`tests/misc/route-guards.test.ts` liest alle `app/**/route.ts`: Ein neuer
ändernder Handler ohne diese Prüfung als erste Anweisung lässt den Test
scheitern. Ausnahmen stehen dort einzeln mit Grund.

**Rahmen fremder Herkunft:** Lenkt fremdes HTML einen Rahmen auf die App
(`Sec-Fetch-Site: cross-site`, Ziel `iframe`, `frame`, `embed` oder `object`),
verwirft `server.ts` die Cookies der Anfrage (`dropCookiesInForeignFrame`), für alle
Wege einschließlich `GET`. Das zieht `SameSite=Lax` für WebKit nach
([sicherheit.md](sicherheit.md#html-vorschau)).

## Eingänge und ihre Prüfung

Ändernde Wege:

| Weg | Anmeldung | Herkunft |
|---|---|---|
| `PUT /api/files`, `PUT`/`DELETE /api/files/<id>` | Sitzung | Grundregel |
| `POST`/`PUT`/`DELETE /api/drops`, `PATCH`/`DELETE /api/drops/<id>`, `POST /api/drops/<id>/import` | Sitzung | Grundregel |
| `PUT /api/repos/import` | Sitzung | Grundregel |
| `POST /api/llm/antwort` | Sitzung | Grundregel |
| `POST /api/notizen`, `PUT /api/notizen/<id>`, `POST /api/notizen/hervorheben` | Sitzung | Grundregel, dazu JSON-Pflicht (415) |
| `PUT /api/grafiken/<id>`, `PUT /api/grafiken/<id>/vorschau` | Sitzung | Grundregel, dazu JSON-Pflicht |
| `POST /api/besuch` | Sitzung | Grundregel, dazu JSON-Pflicht |
| Server Actions (alle Formulare) | Sitzung | Next.js selbst: fremder oder `null`-`Origin` abgelehnt, **fehlender durchgelassen** (nur Warnung im Log). `allowedOrigins` ist nicht gesetzt, es gilt also nur der eigene Host |
| WebSocket `/api/ws` | Sitzung | `Origin` Pflicht, zusätzlich zum Host gilt `AUTH_URL` ([server-worker-ereignisse.md](server-worker-ereignisse.md)) |

Ausnahmen:

| Weg | Anmeldung | Regel und Grund |
|---|---|---|
| `POST /api/teilen` | Sitzung | Kommt vom Betriebssystem, nicht von einer Seite. Speichert nichts Dauerhaftes; direkt in den Eingang nur bei `Sec-Fetch-Site: none`/`same-origin` ([mobil-pwa.md](mobil-pwa.md), [schnelleingang.md](schnelleingang.md)) |
| `POST /api/mcp` | API-Key (Bearer) | Liest nie das Cookie. Ohne `Origin` erlaubt, mit `Origin` nur eigene Adresse, Connector und `MCP_ALLOWED_ORIGINS` ([mcp.md](mcp.md)) |
| `PUT /api/mcp/upload/<token>` | Einmal-Token | Liest kein Cookie, Client ist `curl`. Ohne `Origin` erlaubt, fremder abgelehnt (`assertNoForeignOrigin`) |
| `/git/…` | Basic-Auth (Token) | Liest kein Cookie, Client ist `git`; keine Herkunftsprüfung ([git.md](git.md)) |
| `POST /s/<token>/zugang` | öffentlich, Passwort | Kein Sitzungs-Cookie. Wegen `no-referrer` schickt der Browser `Origin: null`; dann muss `Sec-Fetch-Site` `same-origin` sein (`assertPublicFormOrigin`) |
| `POST /api/auth/…` | Auth.js | CSRF-Token im Formular, `state`/PKCE beim Rückweg ([anmeldung.md](anmeldung.md)) |
| `POST /api/dev-login` | keine | Nur lokal und E2E; `Sec-Fetch-Site: cross-site` abgelehnt, sonst offen (Skripte ohne `Origin`) |
| `POST /api/csp-report` | keine | Berichte des Browsers, nur mit `CSP_REPORT=log`; ändert keine Daten |

Lesende Wege (`GET`) prüfen keine Herkunft: Fremde Seiten können Antworten
nicht lesen, denn die App sendet keine CORS-Kopfzeilen. Mit Sitzung:
`/api/aehnliches`, `/api/drops…`, `/api/files/<id>/content`,
`/api/grafiken/…`, `/api/kalender/ics`, `/api/notizen/erwaehnungen`,
`/api/notizen/suche`, `/api/repos/<id>/raw`, `/api/schnellwechsler`,
`/api/search`, `/api/stichworte`, `/api/teilen/<id>/<n>`,
`/api/verweise/suche`. Öffentlich: `/api/health`, `/api/pdfjs/…`,
`/api/excalidraw-assets/…`, `/sw.js`, `/s/<token>/datei/<id>` und die Weiche
`/login/weiter`. Besonderheiten:

- `GET /api/export`, `/api/export/vorschau`: teuer bzw. im AuditLog, deshalb
  `Sec-Fetch-Site` nur `same-origin`/`none` (`rejectCrossSite`).
- `GET /api/kalender/google/verbinden` und `/callback`: Navigationen zu und
  von Google; den Rückweg schützen `state` und PKCE ([kalender.md](kalender.md)).

## Tests

`tests/misc/request-guards.test.ts` (Regeln als Tabelle, Grenzen,
Fehlerklassen → Status), `tests/misc/route-guards.test.ts` (kein ändernder
Handler ohne Regel), `tests/misc/transfer-pure.test.ts` (`isAllowedOrigin`),
`tests/db/mcp-binaer.db.test.ts` (Ticket), `tests/db/public-shares.db.test.ts`
(Passwortformular), `tests/db/realtime.db.test.ts` (WebSocket).
