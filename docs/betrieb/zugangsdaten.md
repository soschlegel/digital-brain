# Zugangsdaten und Tokens einrichten

Alles, was für Digital Brain bei GitHub, Google und anderen Diensten
eingerichtet werden muss — an einer Stelle. Für jeden Eintrag: wozu er dient,
wo man ihn anlegt, wohin der Wert gehört und was beim Wechsel passiert.

Beispieladresse der Instanz in dieser Anleitung: `https://brain.example.de`
(im Stack die Variable `PUBLIC_URL`, immer **mit** `https://`). Menünamen bei
GitHub und Google ändern sich gelegentlich; die Pfade unten beschreiben den
Weg, die genaue Beschriftung kann abweichen.

**Grundregel:** Geheime Werte stehen nur in den Variablen des Stacks
(Portainer) bzw. lokal in `.env` — nie im Repository, nie in einem Issue,
nie in einem Screenshot.

## Überblick

| Was | Wozu | Pflicht | Wo anlegen | Wohin damit |
|---|---|---|---|---|
| [Datenbank-Passwort](#1-datenbank-passwort) | Postgres im Stack | ja | selbst erzeugen | `POSTGRES_PASSWORD` |
| [`AUTH_SECRET`](#2-auth_secret) | Sitzungen, Verschlüsselung von MFA-Secrets und Git-Tokens | ja | selbst erzeugen | `AUTH_SECRET` |
| [GitHub-OAuth-App](#3-anmeldung-über-github) | Anmeldung „Mit GitHub anmelden“ | ein Anbieter nötig | GitHub → Developer settings | `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` |
| [Google-OAuth-Client](#4-anmeldung-über-google) | Anmeldung „Mit Google anmelden“ | ein Anbieter nötig | Google Cloud Console | `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` |
| [Image auf ghcr.io](#5-container-image-ghcrio) | Portainer lädt das Image | ja | GitHub → Packages | öffentlich stellen oder Token in Portainer |
| [API-Keys](#6-api-keys-für-mcp-und-git) | KI-Assistenten (MCP) und Git | bei Bedarf | in der App | im jeweiligen Client |
| [Token für Git-Spiegel](#7-token-für-spiegel-privater-repositories) | private Repos spiegeln | bei Bedarf | GitHub (o. a.) | in der App am Spiegel |
| [claude.ai-Connector](#8-claudeai-connector-gateway) | Claude im Browser/Handy | bei Bedarf | eigenes Gateway | Verwaltung bzw. `MCP_CONNECTOR_URL` |
| [Google Kalender](#9-google-kalender) | Termine aus Notizen direkt eintragen (der vorausgefüllte Link braucht nichts) | bei Bedarf | Google Cloud Console (Projekt aus Abschnitt 4) | dieselben `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET`, Weiterleitungs-URI ergänzen, Verwaltung → Administration, Schalter bei „Google Kalender (direkt eintragen)“ |
| [Claude als KI-Endpunkt](#11-claude-als-ki-endpunkt-anthropic-api) | Antworten und Kurzfassungen durch Claude (fremder Dienst, kostenpflichtig) | bei Bedarf | Anthropic Console | Verwaltung → KI-Endpunkte (verschlüsselt gespeichert) |
| [Entwicklung: GitHub CLI](#10-für-die-entwicklung-github-cli) | Pull Requests, Project | nur Entwicklung | `gh auth login` | lokal im Schlüsselbund |

## 1. Datenbank-Passwort

Erzeugen und als `POSTGRES_PASSWORD` in die Stack-Variablen eintragen:

```
openssl rand -hex 32
```

Es gilt nur innerhalb des Stacks (die Datenbank hat keinen Port nach außen).
Nachträglich ändern heißt: Passwort auch in der laufenden Datenbank ändern
(`ALTER USER … PASSWORD …`), sonst startet die App nicht mehr.

## 2. `AUTH_SECRET`

```
openssl rand -base64 32
```

Als `AUTH_SECRET` eintragen (mindestens 16 Zeichen). **Sicher aufbewahren und
nie ändern:** Mit einem daraus abgeleiteten Schlüssel sind die TOTP-Secrets
der Zwei-Faktor-Anmeldung und die Zugriffstokens der Git-Spiegel und
Push-Ziele verschlüsselt. Nach einem Wechsel sind sie unlesbar — alle Nutzer
müssen MFA neu einrichten (ein Admin setzt sie zurück), Spiegel- und
Push-Ziel-Tokens müssen neu eingetragen werden. Wiederherstellungscodes funktionieren weiter. Öffentliche
Teilen-Links gelten weiter, ihre Adresse zeigt die App aber nicht mehr an
(neuen Link anlegen, alten widerrufen). Gehört in
jede Sicherung (siehe [sicherung.md](sicherung.md)) — getrennt vom
Datenbank-Dump: Beides zusammen verrät auch die Adressen aktiver
Teilen-Links.

## 3. Anmeldung über GitHub

1. GitHub → Profilbild → **Settings** → ganz unten **Developer settings** →
   **OAuth Apps** → **New OAuth App**.
2. Eintragen:
   - **Application name:** frei, z. B. „Digital Brain“
   - **Homepage URL:** `https://brain.example.de`
   - **Authorization callback URL:**
     `https://brain.example.de/api/auth/callback/github`
3. **Register application.** Die angezeigte **Client ID** ist
   `AUTH_GITHUB_ID`.
4. **Generate a new client secret** — der Wert ist `AUTH_GITHUB_SECRET`. Er
   wird nur einmal angezeigt.
5. Beide Werte in die Stack-Variablen, Stack neu deployen.

Hinweise:

- Die App liest nur die bestätigte E-Mail-Adresse und das Profil. Hinein
  kommt nur, wer mit genau dieser Adresse eingeladen ist (erster Admin:
  `INITIAL_ADMIN_EMAIL`).
- Ändert sich die Adresse der Instanz, die Callback-URL hier anpassen.
- Secret erneuern: neues erzeugen, in den Stack eintragen, neu deployen,
  dann das alte bei GitHub löschen. Bestehende Sitzungen bleiben gültig.
- Lokale Entwicklung braucht das nicht (Dev-Login). Wer es lokal testen will,
  legt eine zweite OAuth-App mit `http://localhost:3000/...` an.

## 4. Anmeldung über Google

1. [console.cloud.google.com](https://console.cloud.google.com) → Projekt
   wählen oder anlegen.
2. **APIs & Dienste → OAuth-Zustimmungsbildschirm:** Nutzertyp „Extern“,
   App-Name und Kontaktadresse eintragen. Es genügen die Standardbereiche
   (E-Mail, Profil, `openid`). Solange der Status „Test“ ist, dürfen sich nur
   die dort eingetragenen **Testnutzer** anmelden — alle Personen eintragen,
   die sich über Google anmelden sollen, oder die App veröffentlichen.
3. **APIs & Dienste → Anmeldedaten → Anmeldedaten erstellen →
   OAuth-Client-ID**, Anwendungstyp **Webanwendung**.
4. **Autorisierte Weiterleitungs-URIs:**
   `https://brain.example.de/api/auth/callback/google`
5. Die **Client-ID** ist `AUTH_GOOGLE_ID`, der **Clientschlüssel**
   `AUTH_GOOGLE_SECRET`. In die Stack-Variablen, neu deployen.

Google muss die E-Mail-Adresse als bestätigt melden, sonst lehnt die App die
Anmeldung ab. Es reicht, einen der beiden Anbieter (GitHub oder Google)
einzurichten; die Anmeldeseite zeigt nur Anbieter, deren `…_ID` gesetzt ist.

## 5. Container-Image (ghcr.io)

GitHub Actions baut das Image bei jedem Merge nach `main` und legt es unter
`ghcr.io/<owner>/digital-brain` ab. Der Workflow nutzt dafür das von GitHub
gestellte `GITHUB_TOKEN` — dort ist nichts einzurichten. Damit Portainer das
Image laden kann, gibt es zwei Wege:

- **Öffentlich stellen (einfach):** GitHub → Profil → **Packages** →
  `digital-brain` → **Package settings** → „Change visibility“ → **Public**.
  Einmalig nach dem ersten Bau.
- **Privat lassen:** GitHub → Settings → Developer settings → **Personal
  access tokens** → Token mit `read:packages` anlegen und in Portainer unter
  **Registries** für `ghcr.io` eintragen (Benutzername = GitHub-Login,
  Passwort = Token).

## 6. API-Keys für MCP und Git

Diese Keys entstehen **in der App**, nicht bei einem fremden Dienst:
**Einstellungen → API-Keys → Neuer Key**. Name, Laufzeit, Projekte/Topics
mit Lesen oder Schreiben und das Transfer-Recht wählen. Der Key
(`dbk_…`) wird genau einmal angezeigt.

- **KI-Assistenten (MCP):** Adresse `https://brain.example.de/api/mcp`,
  Kopfzeile `Authorization: Bearer dbk_…`. Fertige Befehle für Claude Code,
  `.mcp.json` und Claude Desktop stehen auf der API-Key-Seite im Abschnitt
  **Mit KI-Assistenten verbinden**; direkt nach dem Anlegen steht der
  Befehl für Claude Code schon mit dem neuen Key da. Für Claude Code
  (einmal je Rechner, im Terminal):

  ```sh
  claude mcp add --transport http --scope user digital-brain https://brain.example.de/api/mcp --header "Authorization: Bearer dbk_…"
  claude mcp list     # zeigt „digital-brain: … Connected“
  ```

  Entfernen: `claude mcp remove digital-brain --scope user` und den Key in
  der App widerrufen. Ohne `--scope user` gilt der Eintrag nur für das
  Verzeichnis, in dem der Befehl lief.
- **Git:** Clone-URL von der Repo-Seite, Benutzername beliebig, **Passwort =
  API-Key**. Klonen braucht Lesen, Pushen Schreiben (und die Rolle
  **Bearbeiten** im Projekt).

**Welche Rechte für welchen Zweck?**

| Zweck | Zugriff | Transfer |
|---|---|---|
| KI-Assistent soll nur nachschlagen | **Lesen** auf die gewünschten Projekte/Topics | **Aus** |
| KI-Assistent soll Notizen, Links, Dateien, Grafiken anlegen und ändern | **Schreiben** | nach Bedarf |
| KI-Assistent soll Texte an die eigenen Geräte schicken | beliebig | **Ablegen** |
| Git klonen | **Lesen** auf das Projekt/Topic des Repos | **Aus** |
| Git pushen | **Schreiben** | **Aus** |

Ein Key mit Laufzeit (30 Tage, 90 Tage, 1 Jahr) ist sicherer als
**Unbegrenzt**. Je Gerät oder Programm einen eigenen Key anlegen.

Zugriffe eines Keys lassen sich nachträglich ändern (Bearbeiten), ohne den
Key auszutauschen. Geht ein Key verloren oder wurde er sichtbar: widerrufen
und neu anlegen. Die Zwei-Faktor-Anmeldung gilt für API-Keys nicht — der Key
ist selbst das Geheimnis.

## 7. Token für Spiegel privater Repositories

Öffentliche Repositories spiegelt die App ohne Token. Für private braucht der
Spiegel ein Lesetoken des Quell-Dienstes.

**GitHub (fein abgestuftes Token, empfohlen):** Settings → Developer
settings → **Personal access tokens → Fine-grained tokens** → Generate new
token. „Only select repositories“ wählen und unter **Repository
permissions** nur **Contents: Read-only** vergeben. Ablaufdatum setzen.

In der App: Projekt oder Topic → Reiter **Repos** → **Neues Repo** →
**Art:** **Spiegel eines externen Repos (nur lesen)** → **Quell-URL**
`https://github.com/<owner>/<repo>.git` und **Zugriffstoken** eintragen →
**Repo anlegen**. Bei einem vorhandenen Spiegel: Repo → **Einstellungen**.

- Das Token liegt verschlüsselt in der Datenbank (Schlüssel aus
  `AUTH_SECRET`) und wird nie angezeigt, nie in die Repository-Konfiguration
  und nie in eine URL geschrieben.
- Format: nur das Token (dann meldet sich die App als `x-access-token` an,
  wie GitHub es erwartet) oder `benutzer:token` für andere Dienste.
- Läuft das Token ab, zeigt der Spiegel einen Fehler beim Abholen — neues
  Token in den Einstellungen des Spiegels eintragen.
- Spiegel funktionieren nur über `https://` und nur zu öffentlichen Adressen.

**Token für ein Push-Ziel** (eigenes Repo überträgt an GitHub & Co., siehe
[../komponenten/git.md](../komponenten/git.md#push-ziel)): Bei GitHub ein
fein abgestuftes Token nur für das Ziel-Repo mit **Contents: Read and write**,
optional **Pull requests: Read and write** (dann legt die App bei einer
Abweichung den Pull Request selbst an), mit Ablaufdatum. Eintragen in der App
unter Repo → **Einstellungen** → **Push-Ziel** (nur Verwalter). Gespeichert
verschlüsselt wie das Spiegel-Token (eigener Zweck `git.push-token`), nie
angezeigt; ein leeres Feld beim Ändern behält das bisherige. Benutzername nur
für Server, die ihn verlangen (GitLab beliebig, z. B. `oauth2`; Gitea/Codeberg
der eigene). Widerrufen: beim Dienst widerrufen, neues Token eintragen.

## 8. claude.ai-Connector (Gateway)

Claude Code und Claude Desktop verbinden sich direkt mit einem API-Key
(Abschnitt 6). claude.ai im Browser und die Handy-App melden sich per OAuth
an und brauchen dafür ein eigenes, öffentlich erreichbares Gateway vor der
App. Dessen Adresse trägt ein Admin unter **Verwaltung → Adresse des
KI-Connectors** ein (Rückfall: Variable `MCP_CONNECTOR_URL`). Beim Verbinden
fragt das Gateway nach dem persönlichen API-Key.

Vollständige Anleitung: [claude-connector.md](claude-connector.md).

## 9. Google Kalender

Die App erkennt Termine in Notizen („Morgen Besuch Eltern“) und bringt sie
nach Bestätigung in den Kalender — auf zwei Wegen:

- **Vorausgefüllter Kalender-Link und .ics-Datei** — funktioniert sofort,
  ohne jede Einrichtung und ohne Berechtigung. Die App öffnet nur die Seite
  „Termin anlegen“ des Google Kalenders bzw. lädt eine Datei; gespeichert
  wird dort von der Person selbst.
- **Direkt eintragen mit Zielkalender je Topic** — braucht die folgenden
  Schritte. Bis ein Admin es einschaltet, ist es für Nutzer unsichtbar.

Es gibt **keine neue Variable**: Der Kalender nutzt denselben OAuth-Client
wie die Anmeldung über Google (`AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`,
Abschnitt 4). Die Verbindung zum Kalender ist aber **getrennt von der
Anmeldung** — wer sich über GitHub anmeldet, kann trotzdem ein Google-Konto
für den Kalender verbinden. Fehlt die Google-Anmeldung noch, zuerst
Abschnitt 4 bis Schritt 5 durchgehen (die Anmeldung selbst muss niemand
benutzen).

### 9.1 Einrichten bei Google (einmalig, im Projekt aus Abschnitt 4)

1. [console.cloud.google.com](https://console.cloud.google.com) → dasselbe
   Projekt → **APIs & Dienste → Bibliothek** → „Google Calendar API“ →
   **Aktivieren**.
2. **APIs & Dienste → OAuth-Zustimmungsbildschirm** (bzw. „Google Auth
   Platform → Datenzugriff“) → **Bereiche hinzufügen oder entfernen** → diese
   beiden Bereiche ergänzen (über die Suche oder „Manuell hinzufügen“):
   - `https://www.googleapis.com/auth/calendar.calendarlist.readonly` —
     Liste der eigenen Kalender sehen (zum Wählen des Zielkalenders)
   - `https://www.googleapis.com/auth/calendar.events` — Termine in den
     eigenen Kalendern anlegen

   Das ist der kleinste ausreichende Umfang. Bewusst **nicht**
   `calendar.events.owned` — damit ließe sich nicht in einen gemeinsamen
   Familienkalender schreiben, der dem Partner gehört.
3. **Testnutzer:** Solange die App im Status „Test“ ist, dürfen nur die
   eingetragenen Testnutzer zustimmen. Unter **Zielgruppe / Testnutzer**
   jede Person eintragen, die ihren Kalender verbinden soll (die Adresse
   ihres Google-Kontos).

   > **Wichtig — Verbindungen verfallen im Status „Test“.** Laut Google
   > bekommt eine App mit Nutzertyp „Extern“ im Status „Test“ Refresh-Tokens,
   > die nach **7 Tagen** ablaufen, sobald sie mehr als Name, E-Mail und
   > Profil anfragt (Google-Doku „Using OAuth 2.0 to Access Google APIs“,
   > Abschnitt „Refresh token expiration“:
   > <https://developers.google.com/identity/protocols/oauth2#expiration>).
   > Die App zeigt die Verbindung dann als „getrennt“, und die Person muss
   > neu verbinden.
   >
   > Für dauerhafte Nutzung: **OAuth-Zustimmungsbildschirm** (bzw. „Google
   > Auth Platform → Zielgruppe“) → **App veröffentlichen** → Status **In
   > Produktion**. Die Kalender-Bereiche gelten bei Google als „sensibel“;
   > ohne die (aufwendige) Überprüfung durch Google bleibt die App
   > „nicht überprüft“. Nach unserem Verständnis funktioniert sie für eine
   > kleine Familie trotzdem: Beim ersten Verbinden zeigt Google einmalig die
   > Warnung „Google hat diese App nicht überprüft“, die man über
   > **Erweitert → Weiter zu … (unsicher)** bestätigt; die Zahl der Nutzer
   > einer nicht überprüften App ist begrenzt. Das ist **nicht in diesem
   > Projekt geprüft** — Beschriftungen und Grenzen bitte bei Google
   > nachlesen, zu nicht überprüften Apps unter
   > <https://support.google.com/cloud/answer/7454865>.
4. **Branding** (Google Auth Platform → Branding): Die Angaben erscheinen auf
   dem Zustimmungsbildschirm. Die App bringt die verlangten Seiten mit; sie
   sind ohne Anmeldung erreichbar:

   | Feld bei Google | Eintragen |
   |---|---|
   | Startseite der Anwendung | `https://brain.example.de/login` |
   | Link zur Datenschutzerklärung | `https://brain.example.de/datenschutz` |
   | Link zu den Nutzungsbedingungen | `https://brain.example.de/nutzungsbedingungen` |
   | Autorisierte Domain | die Hauptdomain, hier `example.de` |

   Vorher in der App unter **Verwaltung → Betreiber (Datenschutz und
   Nutzungsbedingungen)** Name und Kontaktadresse eintragen — die Seiten
   nennen sie als Verantwortlichen. Diese Angaben sind damit **öffentlich
   sichtbar**. Die Texte beschreiben, was die App tut (einschließlich der
   Zusage zur eingeschränkten Nutzung der Google-Daten, sobald das direkte
   Eintragen eingeschaltet ist). Sie sind **keine Rechtsberatung**: Ob sie
   für die eigene Instanz ausreichen, prüft der Betreiber selbst. Ein Logo
   ist nicht nötig; laut Google löst das Hochladen eines Logos eine
   Überprüfung aus, sobald die App nicht mehr im Status „Test“ ist.
5. **APIs & Dienste → Anmeldedaten** → den OAuth-Client (Webanwendung) aus
   Abschnitt 4 öffnen → **Autorisierte Weiterleitungs-URIs** → zusätzlich
   eintragen:
   `https://brain.example.de/api/kalender/google/callback`
   (die Adresse zeigt die App auch unter **Verwaltung → Google Kalender**).
   Speichern; Änderungen wirken nach wenigen Minuten.

### 9.2 Einschalten in der App

1. Als Admin **Verwaltung → Google Kalender (direkt eintragen)**: den
   Schalter einschalten. Ohne `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET` ist er
   gesperrt. Ausschalten blendet alles wieder aus (Verbindungen bleiben
   gespeichert).
2. Jede Person: **Einstellungen → Kalender → Google-Konto verbinden** →
   bei Google anmelden, **beide** Kalender-Berechtigungen bestätigen. Danach
   steht dort „Verbunden mit …“.
3. Jede Person wählt unter **Zielkalender je Ort** für ihre Projekte bzw.
   Topics einen ihrer Kalender (am Topic sonst der des Projekts). Ein
   gemeinsamer Familienkalender, auf den beide Schreibrecht haben, ist bei
   beiden wählbar.
4. In einer Notiz mit erkanntem Termin: **In den Kalender** → **Direkt
   eintragen in „…“**.

### 9.3 Trennen und Widerruf

- **Einstellungen → Kalender → Trennen** widerruft den Zugriff bei Google und
  löscht Token und Zielkalender in der App. War Google nicht erreichbar, sagt
  die App das — dann den Zugriff zusätzlich unter
  myaccount.google.com → **Sicherheit → Drittanbieter-Zugriff** entfernen.
- Widerruft jemand den Zugriff bei Google, zeigt die App die Verbindung beim
  nächsten Eintragen als „getrennt“ mit **Neu verbinden**.
- Tokens liegen verschlüsselt in der Datenbank (Schlüssel aus `AUTH_SECRET`)
  und werden nie angezeigt. Wer `AUTH_SECRET` ändert, muss die Kalender neu
  verbinden.

### 9.4 Fehlerbilder

| Meldung / Bild | Ursache | Abhilfe |
|---|---|---|
| Google zeigt „Fehler 400: redirect_uri_mismatch“ | Weiterleitungs-URI fehlt oder weicht ab (http/https, Schrägstrich, Port) | 9.1 Schritt 4 genau so eintragen wie unter Verwaltung angezeigt; `PUBLIC_URL` prüfen |
| „Zugriff wurde nicht erlaubt … Testnutzer“ bzw. Google: „Zugriff blockiert“ | Konto ist kein Testnutzer, oder Abbruch | 9.1 Schritt 3 |
| „Die Google Calendar API ist … nicht aktiviert“ | API im Projekt aus | 9.1 Schritt 1 (wirkt nach einigen Minuten) |
| „Es wurden nicht beide Kalender-Berechtigungen erlaubt“ | Häkchen bei Google abgewählt oder Bereich nicht im Zustimmungsbildschirm | neu verbinden und beide bestätigen; 9.1 Schritt 2 |
| „Google hat keinen dauerhaften Zugriff erteilt“ | Google gab kein Refresh-Token | Zugriff unter myaccount.google.com entfernen, neu verbinden |
| „Google lehnt die Zugangsdaten der App ab“ | `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET` falsch oder Client-Typ nicht „Webanwendung“ | Abschnitt 4 |
| Verbindung „getrennt“ | Zugriff widerrufen oder (Status „Test“) abgelaufen | neu verbinden |
| „… kein Schreibrecht“ / „Zielkalender gibt es nicht mehr“ | Kalender gelöscht oder nur lesend geteilt | anderen Zielkalender wählen |

## 10. Für die Entwicklung: GitHub CLI

Nur für die Arbeit am Repository (Pull Requests, GitHub Project), nicht für
den Betrieb:

```
gh auth login
gh auth refresh -s project
```

Benötigte Berechtigungen: `repo`, `workflow` und für das Project `project`.
Das Token liegt im Schlüsselbund des Rechners, nicht im Repository.

## 11. Claude als KI-Endpunkt (Anthropic-API)

Wozu: Claude beantwortet Fragen in der Suche und fasst Inhalte zusammen —
nur in Projekten und Topics, denen der Endpunkt zugewiesen ist
([../komponenten/llm.md](../komponenten/llm.md)). Das ist ein **fremder
Dienst**: Die Inhalte dieser Orte (für Antworten die Frage und passende
Ausschnitte, für Kurzfassungen der Text) gehen an Anthropic. Es gelten die
Bedingungen und Datenschutzbestimmungen von Anthropic; die
Datenschutzerklärung der Instanz nennt das automatisch, solange ein
fremder Dienst eingerichtet ist. Ein lokales Modell im eigenen Netz:
[lokales-llm.md](lokales-llm.md).

1. In der **Anthropic Console** (console.anthropic.com) ein Konto bzw. eine
   Organisation einrichten, Zahlungsweise hinterlegen, unter **API Keys**
   einen Schlüssel anlegen (eigener Workspace und ein Ausgabenlimit sind
   empfehlenswert).
2. In Digital Brain als Admin: **Verwaltung → KI-Endpunkte → Neuer
   KI-Endpunkt**: Schnittstelle **Anthropic Messages API (Claude)**, Adresse
   `https://api.anthropic.com`, Modell als Modell-ID aus der Doku von
   Anthropic (z. B. `claude-haiku-5-5`, `claude-sonnet-5-5` oder
   `claude-opus-5-5`), Schlüssel einfügen, **Fremder Dienst** wählen,
   **Antwort (Token)** großzügig (z. B. 4096 — neuere Modelle denken vor der
   Antwort nach und verbrauchen dafür Token).
3. **Verbindung testen.** Der Schlüssel wird verschlüsselt gespeichert
   (mit `AUTH_SECRET`) und nie wieder angezeigt.
4. Erst die Zuweisung durch einen Verwalter im Abschnitt **KI-Auswertung**
   eines Projekts/Topics schickt Inhalte dorthin — die Auswahl kennzeichnet
   fremde Dienste deutlich.

**Kosten:** Anthropic rechnet je Token ab (Eingabe und Ausgabe, Preise auf
der Website von Anthropic). Die Seite KI-Endpunkte zeigt Anfragen und
ungefähre Token heute und in 30 Tagen. Zusammenfassen läuft im Hintergrund
für jede neue und wesentlich geänderte Notiz, Datei und jeden Link der
zugewiesenen Orte — beim Einschalten auch für den Bestand. Für große Orte
ein günstiges Modell wählen oder nur „Fragen beantworten“ einschalten.

**Wechsel / Widerruf:** neuen Schlüssel in der Console anlegen, beim
Endpunkt unter **Bearbeiten** eintragen, alten in der Console löschen.
Verloren gegangenes `AUTH_SECRET` macht den gespeicherten Schlüssel
unlesbar — dann neu eintragen.

## Wenn etwas kompromittiert ist

| Betroffen | Sofort tun |
|---|---|
| API-Key | In der App widerrufen (wirkt beim nächsten Aufruf), neuen anlegen |
| GitHub-/Google-Client-Secret | Beim Anbieter neues Secret erzeugen, im Stack eintragen, neu deployen, altes löschen |
| Spiegel-Token | Beim Quell-Dienst widerrufen, neues in den Einstellungen des Spiegels eintragen |
| Token eines Push-Ziels | Beim Ziel-Dienst widerrufen, neues unter Repo → Einstellungen → Push-Ziel eintragen |
| API-Schlüssel eines KI-Endpunkts | Beim Anbieter (z. B. Anthropic Console) widerrufen, neuen beim Endpunkt unter **Bearbeiten** eintragen |
| Sitzung eines Nutzers | Admin sperrt den Nutzer (beendet alle Sitzungen) oder setzt dessen MFA zurück |
| `AUTH_SECRET` | Neues setzen und neu deployen: MFA, Spiegel-Tokens und Schlüssel der KI-Endpunkte müssen neu eingerichtet werden (siehe Abschnitt 2). Wer `AUTH_SECRET` **und** einen Datenbank-Dump hat, kennt die Adressen aller aktiven öffentlichen Teilen-Links: diese widerrufen (Freigaben bzw. Mitglieder-Seite) oder den Schalter in der Administration ausschalten. Bestehende Sitzungen liegen in der Datenbank — zum Beenden die betroffenen Nutzer sperren oder die Tabelle der Sitzungen leeren |
| Datenbank-Passwort | In der Datenbank und im Stack ändern, neu deployen |
