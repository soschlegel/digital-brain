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
| [Google Kalender](#9-google-kalender-geplant) | Termine aus Notizen eintragen | geplant | Google Cloud Console | folgt mit der Funktion |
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
der Zwei-Faktor-Anmeldung und die Zugriffstokens der Git-Spiegel
verschlüsselt. Nach einem Wechsel sind beide unlesbar — alle Nutzer müssen
MFA neu einrichten (ein Admin setzt sie zurück), Spiegel-Tokens müssen neu
eingetragen werden. Wiederherstellungscodes funktionieren weiter. Gehört in
jede Sicherung (siehe [sicherung.md](sicherung.md)).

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

## 8. claude.ai-Connector (Gateway)

Claude Code und Claude Desktop verbinden sich direkt mit einem API-Key
(Abschnitt 6). claude.ai im Browser und die Handy-App melden sich per OAuth
an und brauchen dafür ein eigenes, öffentlich erreichbares Gateway vor der
App. Dessen Adresse trägt ein Admin unter **Verwaltung → Adresse des
KI-Connectors** ein (Rückfall: Variable `MCP_CONNECTOR_URL`). Beim Verbinden
fragt das Gateway nach dem persönlichen API-Key.

Vollständige Anleitung: [claude-connector.md](claude-connector.md).

## 9. Google Kalender (geplant)

Noch nicht gebaut. Vorgesehen sind zwei Wege, Termine aus Notizen in den
Kalender zu bringen:

- **Vorausgefüllter Kalender-Link** — braucht keine Einrichtung.
- **Direktes Eintragen mit Zielkalender je Topic** — dafür wird im selben
  Google-Cloud-Projekt wie in Abschnitt 4 nötig sein: die **Google Calendar
  API** aktivieren, im OAuth-Zustimmungsbildschirm die Kalender-Berechtigung
  ergänzen und (im Status „Test“) alle Beteiligten als Testnutzer eintragen.
  Jede Person verbindet danach ihr Google-Konto einmal in der App.

Die genauen Schritte, Berechtigungen und Variablen stehen hier, sobald die
Funktion ausgeliefert ist.

## 10. Für die Entwicklung: GitHub CLI

Nur für die Arbeit am Repository (Pull Requests, GitHub Project), nicht für
den Betrieb:

```
gh auth login
gh auth refresh -s project
```

Benötigte Berechtigungen: `repo`, `workflow` und für das Project `project`.
Das Token liegt im Schlüsselbund des Rechners, nicht im Repository.

## Wenn etwas kompromittiert ist

| Betroffen | Sofort tun |
|---|---|
| API-Key | In der App widerrufen (wirkt beim nächsten Aufruf), neuen anlegen |
| GitHub-/Google-Client-Secret | Beim Anbieter neues Secret erzeugen, im Stack eintragen, neu deployen, altes löschen |
| Spiegel-Token | Beim Quell-Dienst widerrufen, neues in den Einstellungen des Spiegels eintragen |
| Sitzung eines Nutzers | Admin sperrt den Nutzer (beendet alle Sitzungen) oder setzt dessen MFA zurück |
| `AUTH_SECRET` | Neues setzen und neu deployen: MFA und Spiegel-Tokens müssen neu eingerichtet werden (siehe Abschnitt 2). Bestehende Sitzungen liegen in der Datenbank — zum Beenden die betroffenen Nutzer sperren oder die Tabelle der Sitzungen leeren |
| Datenbank-Passwort | In der Datenbank und im Stack ändern, neu deployen |
