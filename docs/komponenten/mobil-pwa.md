# Mobil und installierbare App (PWA)

**Zweck:** Am Handy schnell etwas (Link, Text, Foto, Datei) an die eigene
Ablage schicken und am PC weiterverwenden — und unterwegs suchen und
nachlesen. Die App lässt sich auf den Home-Bildschirm installieren und
erscheint unter Android im Teilen-Menü.

## Seitenbreite (App-Rahmen)
`app/(app)/layout.tsx` begrenzt die Breite des Inhalts **nicht** auf einen
festen Wert: Der Inhalt wächst dynamisch mit dem Fenster (Wunsch des
Eigentümers, breite Monitore auszunutzen); ab `sm` steht links die
Seitenleiste ([oberflaeche.md](oberflaeche.md)). Der Seitenrand wächst mit
— 3 % der Fensterbreite, mindestens 1rem bzw. der sichere Bereich
(`env(safe-area-inset-*)`, `PAGE_GUTTER`); am Handy bleibt es dadurch bei
1rem. Listen und Übersichten füllen die Breite; Einstellungen
und Lesetexte enden bei einer gemeinsamen Breite
([oberflaeche.md](oberflaeche.md#inhaltsbreite)). Fließtext von
Notizen ist nicht eigens begrenzt.

## Bedienung auf schmalen Bildschirmen
- **Navigation:** unter 640 px Breite eine feste **untere Leiste**
  (`BottomNav` in `components/nav-links.tsx`): höchstens drei der
  eingeschalteten Hauptpunkte ([oberflaeche.md](oberflaeche.md#navigation-selbst-bestimmen),
  Vorrang Übersicht, Aufgaben, Notizen, Projekte, Transfer, Suche,
  Posteingang, Freigaben, Hilfe — Standard also Übersicht mit rotem Zähler überfälliger Aufgaben,
  Aufgaben (Sammelseite `/aufgaben`), Notizen (Ansicht `/notizen`, schmal eine Ebene nach der anderen,
  [notizen.md](notizen.md#notizen-ansicht)); die Suche steckt in der Lupe oben), **Neu**
  (Mitte, führt zu `/?schnellnotiz=1`: Schnelleingabe mit Fokus, Umschalter „Notiz | Aufgabe“), „Mehr“
  (bei ruhiger Startansicht zuerst „Übersicht“, dann die Hauptpunkte ohne Platz unten, dann Einstellungen, Hilfe, für
  Admins Verwaltung und Benutzerverwaltung, Abmelden; `details/summary`,
  geht auch ohne JavaScript). Oben eine
  schmale **Leiste** (`components/shell/mobile-bar.tsx`, klebt oben):
  Knopf „Projekte öffnen“ (Punkt, wenn irgendwo Neues ist), Logo, Lupe —
  öffnet den Schnellwechsler als Vollbild ([rag-suche.md](rag-suche.md#schnellwechsler);
  ohne JavaScript ein Link auf `/suche`). Einstellungen zeigen schmal
  erst die gruppierte Liste, dann die Seite mit „← Einstellungen“
  ([oberflaeche.md](oberflaeche.md#einstellungen)). Der Knopf „Projekte öffnen“ öffnet die **Schublade** (oben die Hauptpunkte wie in der Seitenleiste, `NavRows`, darunter der Projektbaum ohne Nadel und Auge — Anheften und Ausblenden stehen im Projektkopf): ein modaler
  `<dialog>` (`showModal`: Fokus bleibt darin, der Rest ist inert,
  `aria-modal`), Escape, „Schließen“ und Tippen auf den abgedunkelten Rand
  schließen, danach geht der Fokus an den Knopf zurück; Navigieren schließt
  ebenfalls. Ab 640 px die **Seitenleiste** mit dem **Konto-Menü** unten
  (`AccountMenu`) mit denselben Zielen wie „Mehr“
  (dort steht die laufende Version ganz unten)
  ([oberflaeche.md](oberflaeche.md)). Beide Menüs nutzen
  `components/menu-details.tsx` bzw. `details/summary` (Escape schließt und
  gibt den Fokus an den Knopf zurück, Klick daneben und Navigieren
  schließen, `aria-expanded` am Knopf). Ist eine Eingabe fokussiert
  (Bildschirmtastatur offen), wird die untere Leiste ausgeblendet.
- **Sichere Bereiche:** `viewport-fit=cover`; obere Leiste, Schublade,
  Seitenleiste, Inhalt, untere Leiste und Vollbild-Editoren halten
  `env(safe-area-inset-*)` frei.
  Android verkleinert das Layout bei offener Tastatur
  (`interactive-widget=resizes-content`).
- **Touch-Regeln** (`app/globals.css`, gelten bei `pointer: coarse` oder
  unter 640 px): Eingaben mit 16 px (iOS zoomt sonst beim Fokus), Knöpfe
  und Eingaben mindestens 44 px hoch. `.hide-on-touch`/`.show-on-touch`
  blenden Bedienelemente je Zeigerart (z. B. Ziehgriff bzw. Kamera-Knopf).
- **Abschnitte** der Projekt-/Topic-Seiten als waagerecht wischbare
  Reiterzeile (unter `xl`); Einstellungen hinter dem Reiter
  „Einstellungen“ mit zweiter Zeile ([oberflaeche.md](oberflaeche.md#abschnittsleiste-von-projekt-und-topic)).
  Der aktive Reiter wird ins Bild geholt.
- **Bilder groß** (`components/lightbox.tsx`, siehe [notizen.md](notizen.md#bild-vollbild)):
  Tippen öffnet, Pinch-Zoom des Browsers bleibt (kein `touch-action: none`).
- **Listen:** Dateiliste schmal einspaltig (Größe, Version, Datum, Index
  als Zeile unter dem Namen); Versionen einer Datei als Liste.
  Mitglieder, API-Keys, Verwaltung umbrechen bereits zeilenweise.
  Code-/Diff-Ansichten scrollen innerhalb ihres Kastens.
- **Niedriger Kopf** (gemessen bei 390 px, Oberkante ab Seitenanfang): Reiter
  eines Projekts beginnen bei 213 statt 263 px, die erste Notiz bei 273 statt
  375 px, das Textfeld des Notiz-Editors bei 288 statt 510 px. Dafür stehen
  „Anheften“/„Ausblenden“ hinter „…“ (`ProjectHeadActions`), das
  Rollen-Etikett in der Zeile des Rücksprungs; Detailseiten
  (`data-compact-head`) lassen beides weg, der Editor (`data-editor-head`)
  auch Rücksprung, Reiter und sichtbare Überschrift. Bei offener Tastatur
  bleibt es dabei: Ansicht, Status und „Fertig“ haften oben.
- **Editoren:** Werkzeugleiste des Notiz-Editors einzeilig wischbar;
  Mermaid-Editor untereinander; Notiz-, Mermaid- und Excalidraw-Editor mit
  Knopf „Vollbild“ (`components/fullscreen.tsx`: Überlagerung über
  Leisten und Navigation, sichere Ränder frei; Mermaid im Vollbild
  schmal je zur Hälfte Quelltext und Vorschau).
- **Formulare:** passende `inputmode`, `autocomplete`, `autocapitalize`,
  `enterkeyhint` (Suche, Login, MFA-Code `numeric`/`one-time-code`,
  Kurznamen, Branches, URLs).
- **Übersicht:** Kacheln kompakt (Zahl und Kurzwort), Schnellnotiz schmal
  vor der Liste als eine Zeile, die beim Antippen aufklappt;
  `/?schnellnotiz=1` (Verknüpfung der App, Knopf „Neu“) setzt den Fokus ins
  Textfeld.
- **Transfer:** schmal „Foto aufnehmen“ (`<input capture>` — öffnet die
  Kamera-App, die Seite selbst bekommt keinen Kamerazugriff; die
  Permissions-Policy `camera=()` bleibt; das Mikrofon ist für die eigene
  Herkunft frei, `microphone=(self)`, fürs Diktieren in der Schnelleingabe) und „Einfügen“ (Zwischenablage per
  Knopf, Bilder werden hochgeladen); Knöpfe zweispaltig.

## Installierbar
- **Manifest** `app/manifest.ts` → `/manifest.webmanifest`: Name,
  Kurzname, `display: standalone`, `start_url`/`scope` `/`, Farben
  (`theme_color` = Leistenfarbe des hellen Designs `#eeeff3`,
  `background_color` = Seitenhintergrund `#f6f6f8`), Icons
  192/512 (`any` und `maskable`) und SVG, Verknüpfungen Suche, Transfer,
  Neu (`/?schnellnotiz=1`), Diktieren (früher „Sprachnotiz“, Adresse
  unverändert `/?schnellnotiz=1&sprache=1`: Knopf „Diktieren“ hervorgehoben,
  kein automatischer Start, weil das Öffnen keine Nutzergeste ist —
  [schnelleingang.md](schnelleingang.md#installierte-app)), Teilen-Ziel
  (unten), `id` `/`.
- **`launch_handler: { client_mode: ["navigate-existing", "auto"] }`:**
  Chromium öffnet bei einem Link in den Scope der installierten App (aus
  Mail, Chat, Mitteilung; Desktop ab Chrome 139 „navigation capturing“)
  standardmäßig ein **neues** App-Fenster. Mit `navigate-existing` wird das
  zuletzt benutzte App-Fenster nach vorn geholt und navigiert; Browser ohne
  Unterstützung nehmen `auto`. Quellen:
  [MDN launch_handler](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/launch_handler),
  [Chrome: Navigation management into installed PWAs](https://developer.chrome.com/docs/capabilities/pwa-navigation-management).
  Ob ein Link überhaupt in der App landet, entscheidet das System (Android
  „Unterstützte Links öffnen“, Chrome-App-Einstellungen am Desktop; iOS nie)
  — beschrieben in der Anwender-Hilfe „Am Handy“. `handle_links` ist nicht
  gesetzt (nur ein früher Vorschlag, in Chromium nicht ausgeliefert).
  Nicht automatisch prüfbar: ob das Teilen-Ziel (POST) unter
  `navigate-existing` im vorhandenen Fenster landet; die Spezifikation
  behandelt POST-Starts nicht eigens.
- **Links innerhalb der App** (`components/pwa/same-window-links.tsx`, im
  App-Layout): `target="_blank"` auf eine Adresse **derselben Herkunft**
  (z. B. eine absolute Adresse der Instanz in einer Notiz, einem Link oder
  Transfer-Text) öffnete in der installierten App ein zweites Fenster. Ein
  Klick-Handler (Ereignisdelegation) navigiert solche Links im selben
  Fenster (Seiten per Router, `/api/…` als Seitenaufruf). Ausgenommen:
  fremde Herkunft, `download`, `data-new-tab` (ausdrücklich neuer Tab: „Im
  Browser öffnen“ beim PDF, „Original öffnen“ im Bild-Vollbild),
  Strg/Umschalt/Mittelklick. Die Herkunft kennt verlässlich nur der Browser
  (hinter dem Proxy), deshalb kein Umschreiben beim Rendern; im DOM tragen
  solche Links weiter `target="_blank"`. Feste interne Links mit
  `target="_blank"` (Datenschutz/Nutzungsbedingungen in der Administration)
  sind entfernt. Formulare mit `target` und `window.open` gibt es nicht.
- **Icons:** Quellen `public/icons/icon.svg` (abgerundet) und
  `maskable.svg` (randlos, Motiv in der sicheren Zone); PNGs erzeugt
  `node scripts/icons.mjs` (nutzt `sharp`, das Next.js ohnehin mitbringt —
  keine eigene Abhängigkeit). Apple-Touch-Icon 180 px,
  `apple-mobile-web-app-*`, `theme-color` hell/dunkel in der Farbe der
  Leisten (`--sidebar`: `#eeeff3` bzw. `#1a1c22`, Root-Layout). Die
  Offline-Seite nutzt dieselben Töne.
- **Hinweis** `components/pwa/install-hint.tsx` auf der Übersicht: wo der
  Browser `beforeinstallprompt` liefert (Chromium) ein Knopf
  „Installieren“, auf iOS die Anleitung „Teilen → Zum Home-Bildschirm“.
  „Nicht mehr zeigen“ merkt sich der Browser (`localStorage`); in der
  installierten App erscheint er nie.
- **Einstellungen → App** (`/einstellungen/app`,
  `components/pwa/install-app.tsx`): dauerhaft erreichbar. Mit gespeichertem
  `beforeinstallprompt` ein Knopf „App installieren“ (Dialog des Browsers,
  das Angebot gilt einmal), sonst die Anleitung für die erkannte Plattform
  (Android-Browsermenü, iOS „Teilen → Zum Home-Bildschirm“, Desktop
  Adressleisten-Symbol), die übrigen unter „Andere Geräte“; im
  Anzeigemodus `standalone` „Bereits installiert“. Gemeinsamer Stand in
  `components/pwa/install-state.ts` (`useInstallMode`, `promptInstall`);
  das Ereignis fängt weiterhin `PwaRegister` im Root-Layout früh ab.
  Menüeintrag „App installieren“ (Konto-Menü, „Mehr“) mit
  `hideWhenInstalled` — in der installierten App ausgeblendet.

## Service Worker (`/sw.js`, `lib/pwa/service-worker.ts`)
Klein und von Hand (kein Workbox). Die App ist angemeldet und
datenführend, deshalb:

| Anfrage | Verhalten |
|---|---|
| `/_next/static/…` (Inhalts-Hash im Namen) | Cache zuerst, sonst Netz und speichern (nur 200, eigene Herkunft) |
| Icons, `/offline.html` | bei der Installation vorab geladen |
| Seitenaufruf (Navigation) | immer Netz, **nie gespeichert**; ohne Netz die Offline-Seite |
| `/api/…`, `/git/…`, `Range`, alles außer GET, fremde Herkunft, `/sw.js` | **nicht angefasst** (WebSocket, Uploads als Datenstrom, Server Actions, MCP, Downloads, Git-HTTP, Teilen-Ziel laufen wie ohne Worker) |
| alles andere (z. B. Daten der clientseitigen Navigation) | nicht angefasst |

- **Update:** Der Cache heißt `digitalbrain-statisch-<Build-Kennung>`
  (`APP_BUILD_ID`, beim Bauen in `next.config.mjs` gesetzt). Jeder Release
  ist damit ein neuer Worker: `skipWaiting` + `clients.claim`, alte Caches
  werden beim Aktivieren gelöscht. `/sw.js` kommt mit `no-cache`, die
  Anmeldung nutzt `updateViaCache: "none"`. Da Seiten nie aus dem Cache
  kommen, hängt niemand an einem alten Stand.
- **Abmelden:** Im Cache liegt nie etwas Privates (nur Build-Dateien,
  Icons, Offline-Seite) — es gibt nichts zu löschen. Geprüft im E2E.
- **Navigation Preload** bewusst aus: Er würde auch Downloads unter
  `/api/` doppelt anfragen. Auch der PDF-Betrachter läuft am Worker vorbei:
  Seiten (Range-Anfragen auf `/api/files/…/content`) und die pdf.js-Dateien
  unter `/api/pdfjs/…` (dafür unveränderlich im HTTP-Cache).
- **Push-Mitteilungen** (Erinnerungen, [erinnerungen.md](erinnerungen.md)):
  `push` zeigt die Mitteilung (Titel, Text, Tag, Icon; kaputte Nutzlast →
  neutrale Mitteilung), `notificationclick` holt ein offenes Fenster der App
  nach vorn (fokussiertes zuerst, dann sichtbares) und navigiert es; ein
  nicht gesteuertes Fenster (dort scheitert `navigate`) bekommt die
  Nachricht `db-navigate` und navigiert selbst (`SameWindowLinks`). Nur
  ohne offenes Fenster `openWindow`. Ziele nur als interne Pfade.
  Am Caching ändert das nichts. `SW_REVISION` im Quelltext erhöhen, wenn
  sich das Verhalten des Workers ändert (2 = Push, 3 = Fenster-Wiederverwendung).
- **App-Zähler:** `navigator.setAppBadge` mit der Zahl überfälliger Aufgaben,
  nur wo vorhanden und nur, wenn die Person es eingeschaltet hat
  (`components/reminders/app-badge.tsx`).
- Angemeldet wird der Worker nur im Produktions-Build
  (`components/pwa/pwa-register.tsx`); im Entwicklungsserver meldet die App
  einen alten Worker ab.

**Ohne Anmeldung erreichbar** (`proxy.ts`, `PUBLIC_PATHS`):
`/manifest.webmanifest`, `/sw.js`, `/offline.html`, `/icons/…` — der
Browser lädt Manifest und Icons ohne Cookies, und Updates des Workers
müssen auch nach dem Abmelden gehen. Keine dieser Dateien enthält
Nutzerdaten; sie bekommen weiter die Sicherheits-Kopfzeilen.

**CSP:** keine Änderung nötig — `worker-src 'self' blob:` und
`manifest-src 'self'` standen schon in der Richtlinie
([sicherheit.md](sicherheit.md)). Die Offline-Seite hat kein Skript, nur
Inline-Stile (`style-src 'unsafe-inline'` gibt es ohnehin).

## Teilen an Digital Brain (Web Share Target)
Manifest: `share_target` → `POST /api/teilen`,
`multipart/form-data`, Felder `title`, `text`, `url`, Dateien `dateien`.

**Ablauf**
1. `POST /api/teilen` (`app/api/teilen/route.ts`): verlangt eine
   **vollwertige Sitzung** (inkl. MFA). Ohne Sitzung wird der Rumpf nicht
   gelesen; Weiterleitung zur Anmeldung mit Rücksprung auf
   `/teilen?status=abgemeldet` — dort steht nach der Anmeldung, dass das
   Geteilte verloren ist und noch einmal geteilt werden muss. Halbe
   Sitzung → MFA-Seite mit demselben Ziel.
2. Der Rumpf wird **gestreamt** gelesen (`lib/share/multipart.ts`, kleiner
   eigener Leser; `Request.formData()` hielte alles im Speicher). Grenzen
   mit sofortigem Abbruch: je Datei und zusammen `MAX_DROP_BYTES`
   (+ 1 MB Rahmen), höchstens 10 Dateien, Text wie im Transfer; schon die
   angegebene `Content-Length` wird geprüft. Zu groß →
   `/teilen?status=zu-gross`, nichts bleibt liegen.
3. Abgelegt wird nur in eine **kurzlebige Zwischenablage**
   (`lib/share/staging.ts`): `DATA_DIR/teilen/<32 Hex>/` mit `meta.json`
   und `f0`, `f1`, … (Namen nie aus Eingaben), gebunden an **Nutzer und
   Sitzung**, 30 Minuten gültig, höchstens 5 offene je Nutzer (ältere
   fallen weg). Aufgeräumt wird beim nächsten Teilen und im Wartungslauf
   (`maintenance.cleanup`).
   **Fester Eingang** ([schnelleingang.md](schnelleingang.md#teilen-mit-eingang)):
   Hat die Person einen gültigen Eingang und trägt die Anfrage
   `Sec-Fetch-Site: none` (vom Browser selbst ausgelöst), wird gleich dort
   gesichert und auf `/teilen/gesichert` geleitet („Öffnen“, „Woanders
   ablegen“). Scheitert das, bleibt die Zwischenablage, und es geht mit
   Hinweis weiter wie in Schritt 4.
4. Weiterleitung (303) auf **`/teilen/<id>`**: zeigt Text/Link
   (Links nur http/https, nie HTML) und Dateien (Vorschaubild über
   `/api/teilen/<id>/<n>`, nur Rasterbilder, Sandbox-CSP, `no-store`).
   Knöpfe: **An Transfer schicken** (Standard außer bei geteilten Adressen; Text als ein Eintrag, jede
   Datei als eigener — `createTextDrop`/`createFileDrop`), **In ein
   Projekt oder Topic** (Ziel wie bei der Schnellnotiz, zuletzt benutztes
   vorausgewählt, Cookie `db_schnellnotiz_ziel`; Text als Notiz über
   `createQuickNote`, Dateien über `createFile` in die Wurzel des Orts,
   bei gleichem Namen `name (2).ext`), **Verwerfen**.
   **Geteilte Adresse → Link** (`isLinkShare`): Findet `shareUrl(meta)`
   genau eine Adresse (Feld `url`, ein Text, der nur eine Adresse ist, oder
   ein Text mit genau einer Adresse darin), wurden keine Dateien geteilt und
   ist der übrige Text höchstens 500 Zeichen (`LINK_SHARE_TEXT_MAX`, Titel
   bzw. Begleitsatz der teilenden App), steht oben **Als Link speichern**
   (Hauptknopf; Transfer wird dann zum Nebenknopf) mit Ziel, leerem
   Titelfeld und dem Vorschlag darunter („Leer lassen für „…““,
   `shareLinkTitleSuggestion`, [links.md](links.md#titelwahl)); daneben
   **Als Notiz ablegen** (`as=notiz`). Der Abschnitt „In ein Projekt oder
   Topic“ entfällt dann — eine geteilte Adresse landet nicht mehr als
   Notiz, die nur aus der Adresse besteht. Bei längerem Text bleibt die
   Notiz Standard, **Nur die Adresse als Link speichern** (`as=link`) geht
   trotzdem. Beide Formulare laufen über `shareToPlaceAction` →
   `shareToPlace` (entscheidet ohne `as` selbst) → `shareToBookmark` über
   `createQuickBookmark` (der geteilte Titel nur als Kandidat
   `sharedTitle`, der Text ohne Adresse als Beschreibung). Danach auf den
   Link mit `?hinweis=link` („Als Link gespeichert“) bzw., wenn die Adresse
   am Ziel schon gespeichert ist (nichts doppelt), mit `?hinweis=schon`.

   Was Android beim Teilen typischerweise mitschickt (Felder `title`,
   `text`, `url`): Browser `title` = Seitentitel, die Adresse meist in
   `text`; Apps wie Reddit, TikTok, YouTube die Adresse (mit
   Tracking-Parametern) in `text`, dazu als `title` oft nur den App-Namen
   oder nichts, manchmal einen Begleitsatz vor der Adresse. Deshalb zählt
   der geteilte Titel nur als einer von mehreren Kandidaten. Erst diese Server
   Actions speichern; danach ist die Zwischenablage leer. Teilweise
   Fehler (z. B. Kontingent) werden vermerkt — ein zweiter Versuch legt
   nichts doppelt an.

**Sicherheitsüberlegung (CSRF).** Der POST kommt vom Betriebssystem, nicht
aus einem eigenen Formular; Origin-Prüfung und Server-Action-Schutz greifen
dort nicht. Ein fremdes Formular könnte denselben POST senden. Darum:
- Der POST speichert **nichts Dauerhaftes** und löst keine Aktion aus.
  Gespeichert wird erst über eine Server Action auf der eigenen Seite
  (Herkunftsprüfung von Next.js, Sitzung). Einzige Ausnahme: fester
  Eingang **und** `Sec-Fetch-Site: none`/`same-origin` — ein fremdes
  Formular trägt `cross-site`/`same-site` und bekommt weiter die
  Bestätigungsseite ([schnelleingang.md](schnelleingang.md#teilen-mit-eingang)).
- Die Zwischenablage ist an **Nutzer und Sitzung** gebunden; fremde,
  abgelaufene oder schon übernommene Kennungen sehen gleich aus
  („nicht mehr vorhanden“).
- Das Sitzungs-Cookie ist `SameSite=Lax`: Bei einem fremden
  Cross-Site-POST schickt der Browser es gar nicht mit — die Anfrage
  landet bei der Anmeldung. Das Teilen aus dem System ist dagegen eine vom
  Browser selbst ausgelöste Navigation und trägt das Cookie.
- Schlimmstenfalls kann eine fremde Seite also eine Bestätigungsseite mit
  untergeschobenem Inhalt erzeugen (nur wenn Lax umgangen wäre); ohne
  Tippen des Nutzers passiert nichts, und es sind höchstens 5 Vorgänge à
  30 Minuten mit Größenlimit. Ratenbegrenzung wie Uploads (`upload`).

**iOS/iPadOS:** Safari unterstützt kein Web Share Target — Digital Brain
erscheint dort nicht im Teilen-Menü. Ersatz: Transfer-Seite mit
„Einfügen“, „Foto aufnehmen“ und „Dateien wählen“ (installiert als App vom
Home-Bildschirm aus ein Tipp). Die Seite `/teilen` erklärt beides.
Auch unter Android geht das Teilen nur aus der **installierten** App
(Chromium-Browser).

## Rechte
Ausschließlich über die vorhandenen Dienste und damit `lib/access`
(`createNote`/`createFile`: EDITOR am Ziel; Transfer gehört immer dem
Nutzer). Die Zwischenablage selbst ist nur für ihren Besitzer in seiner
Sitzung lesbar.

## Betrieb
- Service Worker und Installation brauchen **https** (Ausnahme
  `localhost`). Hinter Caddy ist nichts Besonderes einzustellen.
- Das Image enthält `public/` (Icons, Offline-Seite).
- Neue Unterordner `DATA_DIR/teilen/` (legt die App an).

## Tests
`tests/misc/share.test.ts` (multipart-Leser über Stückgrenzen, Grenzen,
kaputte Formulare, Dateinamen; Zwischenablage: Bindung an Nutzer und
Sitzung, Ablauf, Höchstzahl, Aufräumen; Text ohne Doppelungen),
`e2e/schnelleingang.spec.ts` (Teilen direkt in den Eingang und Rückfall),
`tests/misc/pwa.test.ts` (Manifest; Worker in einer nachgebildeten
Worker-Umgebung: Navigation nie gespeichert, offline Offline-Seite,
`/api`, `/git`, Range, POST unberührt), `e2e/mobil.spec.ts` (Pixel-Profil
360 px: untere Leiste, Treffflächen, kein waagerechtes Scrollen auf den
Hauptseiten, Schnellnotiz, Transfer mit Text und Foto, Notiz im mobilen
Editor; Manifest/Icons/sw.js ohne Anmeldung, Worker steuert die Seite,
Offline-Seite, nach dem Abmelden nur statische Dateien im Cache;
Teilen-Ziel ohne Sitzung speichert nichts, mit Sitzung erst nach
Bestätigung, andere Sitzung sieht nichts, Übernahme in Transfer und als
Notiz, zu groß und zu viele Dateien abgelehnt; gelesene Notiz: kein
Kopf-Suchfeld, Text in der oberen Bildschirmhälfte ohne Rollen-Etikett,
Stand und „Versionen“ im Kopf, diese stattdessen unter „Mehr“, Menü „Mehr“
im Fenster; dessen Scrollen prüft `e2e/mehr-menue.spec.ts`).

`e2e/bilder-app.spec.ts`: Manifest mit `launch_handler`; Einstellungen →
App (Anleitung, nachgebildetes `beforeinstallprompt`, nachgebildetes
`standalone`); Links: relative ohne `target`, externe mit `target="_blank"`,
absolute Adresse der eigenen Instanz öffnet kein neues Fenster.
`tests/misc/pwa.test.ts`: `launch_handler`, Mitteilungsklick bevorzugt
das fokussierte Fenster, ungesteuertes Fenster per Nachricht.

**Nicht automatisch prüfbar:** echte Geräte, iOS Safari, eine wirklich
installierte App (Fensterwiederverwendung durch `launch_handler`, Links aus
anderen Apps, Teilen-Ziel unter `navigate-existing`) und das Teilen aus dem
Android-Teilen-Menü, echte Push-Zustellung (siehe [erinnerungen.md](erinnerungen.md)).

Untere Leiste und Tastatur: Die Leiste blendet sich aus, solange die
Bildschirmtastatur offen ist — erkannt über `visualViewport`
(`components/shell/keyboard-watch.tsx`, `data-tastatur` am `<html>`), nicht
über den Fokus eines Feldes.
