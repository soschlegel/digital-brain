# API-Keys

**Zweck:** Persönliche Schlüssel für MCP und Git-HTTP, beschränkt auf
Projekte/Topics.

Abgrenzung: Für Git an **einem** Repo gibt es eigene **Zugriffstokens**
(`dbr_…`, [git.md](git.md#zugriffstokens), Regel 9 in [rechte.md](rechte.md)):
eigene Akteur-Art, nur Git-HTTP, nur dieses Repo, Ablauf Pflicht. Der
API-Key-Weg für Git bleibt davon unberührt; `actorFromApiKey` kennt das
Format `dbr_` nicht, ein Token gilt deshalb nie als Bearer an `/api/mcp`.

**Verhalten**
- Format `dbk_<12 Hex>_<43 Zeichen>`; gespeichert werden nur `prefix` und
  SHA-256 (`hash`), Klartext wird genau einmal angezeigt
  (`lib/auth/api-key-format.ts`).
- Anlegen unter „Einstellungen → API-Keys“: Name, Laufzeit (30/90/365 Tage,
  unbegrenzt), Scopes je Projekt oder Topic mit `READ`/`WRITE`. Nur Ziele,
  die der Nutzer selbst mindestens lesen darf. Dazu das **Transfer-Recht**
  (aus / ablegen / lesen und ablegen, Standard aus, Spalte
  `transferAccess`), unabhängig von den Scopes. Mindestens ein Scope oder
  ein Transfer-Recht. Dazu der Schalter **„Darf Topics anlegen“**
  (`topicCreate`, Standard aus): erlaubt dem MCP-Werkzeug `create_topic`
  das Anlegen von Topics — nur in Projekten mit `WRITE`-Scope am ganzen
  Projekt, die der Nutzer verwalten darf ([rechte.md](rechte.md), Regel 5a).
  Bestehende Keys behalten „aus“. Ebenso der Schalter **„Darf in Repos
  schreiben (Commits)“** (`repoWrite`, Standard aus, Migration
  `20261226100000_api_key_repo_write`): erlaubt dem MCP-Werkzeug
  `commit_repo_files` Commits in eigene Repos — nur wo der Key wirksam
  EDITOR ist, nie in Spiegel, nie im Archiv ([rechte.md](rechte.md),
  Regel 5b). `git push` über HTTP hängt nicht daran. Ebenso der Schalter
  **„Darf Dateien von Adressen laden“** (`fileFromUrl`, Standard aus,
  Migration `20261230100000_mcp_binaer`): erlaubt `upload_file`/
  `replace_file` mit `url` — der Server lädt die Datei von einer
  öffentlichen `https://`-Adresse. Wirkt nur, wenn zusätzlich der
  Instanz-Schalter „Zielseiten gespeicherter Links abrufen“ an ist und der
  Key irgendwo `WRITE` hat ([rechte.md](rechte.md), Regel 5c;
  [mcp.md](mcp.md#binärdateien)). Die Liste zeigt Scopes, Transfer-Recht,
  „Darf Topics anlegen“, „Darf in Repos schreiben (Commits)“ und „Darf
  Dateien von Adressen laden“.
- Widerrufen setzt `revokedAt`; Liste zeigt letzte Nutzung.
- **Bearbeiten** (`updateApiKey`, Seite `/einstellungen/api-keys/<id>`):
  Name, Ablauf, Scopes, Transfer-Recht, Topic-, Repo- und Adress-Schalter eines eigenen, nicht widerrufenen
  Keys. Nur der Besitzer (auch Admins nicht für fremde Keys; die dürfen nur
  widerrufen), nur per Web-Sitzung. Fremde/unbekannte Keys → wie nicht
  vorhanden. Präfix, Hash und Geheimnis ändern sich nie; der Klartext
  erscheint nicht erneut.
  - Scopes werden in einer Transaktion **als Ganzes ersetzt** (löschen +
    neu anlegen), geprüft von derselben Funktion wie beim Anlegen
    (`resolveScopes`: nur lesbare Ziele, doppelte Ziele → das erste).
    Danach muss wie beim Anlegen ein Scope oder ein Transfer-Recht bleiben.
  - **Scopes ohne Zugriff:** Hat der Nutzer das Recht am Ziel verloren, ist
    der Scope ohnehin wirkungslos (Minimum aus Nutzerrecht und Scope).
    `listApiKeys`/`getApiKey` liefern je Scope `available`; Liste und
    Formular zeigen „kein Zugriff mehr“. Neu setzen lässt er sich nicht
    (`resolveScopes` lehnt ab). Das Formular schickt die Scopes immer
    vollständig, Speichern entfernt ihn also; eine Änderung nur am Namen
    über den Dienst lässt ihn stehen.
  - **Ablauf:** unverändert, 30/90/365 Tage ab heute oder unbegrenzt;
    vergangene Daten abgelehnt. Ein abgelaufener Key wird durch ein neues
    Datum wieder gültig (gewollt; Audit `reactivated: true`).
  - Ohne Änderung kein Schreiben und kein Audit-Eintrag; sonst
    `apikey.update` mit Präfix und Vorher/Nachher (Name, Ablauf,
    Transfer-Recht, Topic-, Repo- und Adress-Schalter, Scopes als Ids + Zugriff) — ohne Hash/Geheimnis.
  - **Wirkung sofort:** Nirgends wird ein Key-Akteur über eine Anfrage
    hinaus gehalten — `actorFromApiKey` liest Key und Scopes bei jedem
    MCP- und Git-HTTP-Aufruf neu (MCP: auch Werkzeugliste und `Places` je
    Anfrage). Die Echtzeit-Verbindung (`/api/ws`) nimmt keine API-Keys an.
    MCP-Clients können ihre Werkzeugliste zwischenspeichern; ein dann
    nicht mehr erlaubtes Werkzeug lehnt der Server ab.
- Auswahl der Zugriffe (`scope-picker.tsx`) ist für Anlegen und Bearbeiten
  dieselbe; die Server Actions lesen sie mit `scopesFromForm` (zod).
- **Welcher Key?** `getOwnApiKeyInfo(actor)` liefert dem Key-Akteur seinen
  eigenen Key (nur `actor.apiKeyId`, Web-Sitzung → nicht anwendbar) frisch
  aus der Datenbank: Name, Präfix, Zeiten, Transfer-Recht, Topic-, Repo- und Adress-Schalter,
  Scopes mit Namen und `available`, handelnder Nutzer — nie Hash oder
  Klartext. Genutzt vom MCP-Werkzeug `get_key_info` ([mcp.md](mcp.md)). Die
  Key-Liste zeigt den Präfix (Monospace) neben dem Namen, so lässt sich die
  Auskunft auch bei gleichnamigen Keys einem Eintrag zuordnen.
- `actorFromApiKey(token)` (`lib/auth/api-keys.ts`) prüft Format, Hash
  (konstante Zeit), Ablauf, Widerruf, Sperre des Nutzers, schreibt
  `lastUsedAt` (höchstens minütlich) und liefert einen `Actor` mit Scopes.
  `actorFromApiKeyId(keyId)` macht dieselben Prüfungen ohne Geheimnis — nur
  für Wege, auf denen ein anderes, an genau diesen Key gebundenes Geheimnis
  schon geprüft ist (Upload-Ticket, [mcp.md](mcp.md#binärdateien)).
  `bearerToken(header)` liest `Authorization: Bearer …`.
- Datenbank: CHECK „genau Projekt oder Topic“, je Key und Ziel höchstens
  ein Scope (Teilindizes).
- Verwaltung nur über Web-Sitzung; Anlegen/Bearbeiten/Widerrufen im AuditLog.

**Rechte:** Anlegen, Bearbeiten und Widerrufen nur per Web-Sitzung und
nur für eigene Keys (Admins dürfen fremde Keys widerrufen, nicht
bearbeiten). Wirksam ist immer das Minimum aus Nutzerrecht und Scope
([rechte.md](rechte.md), Regel 5). Die Zwei-Faktor-Anmeldung gilt für Keys
nicht; der Key ist selbst das Geheimnis.

**Abhängigkeiten:** `lib/access` (Scopes, Transfer-Recht), MCP
([mcp.md](mcp.md)), Git-HTTP ([git.md](git.md)), Verwaltung (Adresse des
Connectors für den Abschnitt „Mit KI-Assistenten verbinden“). Anwender-Hilfe:
`docs/anwender/12-ki-assistenten-verbinden.md` und
`13-einstellungen-und-api-keys.md`; Betrieb:
[../betrieb/zugangsdaten.md](../betrieb/zugangsdaten.md#6-api-keys-für-mcp-und-git).

**Tests:** `tests/auth/auth-pure.test.ts`, `tests/db/access.db.test.ts`,
`tests/db/api-keys.db.test.ts` (Bearbeiten),
`e2e/api-keys.spec.ts`, `tests/db/mcp.db.test.ts` (Keys am MCP-Endpunkt),
`tests/db/mcp-topics.db.test.ts` (Topic-Schalter, `create_topic`),
`tests/db/mcp-repo-write.db.test.ts` (Repo-Schalter, `commit_repo_files`),
`tests/db/mcp-binaer.db.test.ts` (Adress-Schalter, Upload-Tickets),
`tests/db/move-cross.db.test.ts` (`get_key_info`: neuer Name sofort, kein Hash).

**MCP:** Die API-Key-Seite zeigt den Abschnitt „Mit KI-Assistenten verbinden“
(MCP-Adresse, Beispiele, Adresse des claude.ai-Connectors aus der Verwaltung
bzw. `MCP_CONNECTOR_URL`) und nach dem Anlegen den fertigen Befehl für Claude
Code — siehe [mcp.md](mcp.md).
