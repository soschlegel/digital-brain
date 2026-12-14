# claude.ai-Connector über das Gateway einrichten

claude.ai (Browser), Claude Desktop und die Claude-App auf dem Telefon
binden MCP-Server als **Custom Connector** ein. Den ruft Anthropic aus der
Cloud auf und meldet sich per **OAuth** an — nicht mit einem festen
API-Key. Digital Brain selbst spricht kein OAuth: Davor steht ein eigenes
**OAuth-Gateway** (separates Repository, dasselbe wie im Schwesterprojekt).
Es zeigt beim Verbinden eine Anmeldeseite, auf der man seinen persönlichen
API-Key (`dbk_…`) einträgt, und reicht ihn danach bei jedem Aufruf als
`Authorization: Bearer dbk_…` an `/api/mcp` weiter.

```
claude.ai (Cloud) ──OAuth──▶ Gateway (https, öffentlich) ──Bearer-Key──▶ Reverse-Proxy ──▶ Digital Brain /api/mcp
```

Claude Code und `mcp-remote` brauchen das Gateway nicht; sie schicken den
Key direkt (Anleitung auf **Einstellungen → API-Keys**, Abschnitt **Mit
KI-Assistenten verbinden**).

## Ohne Gateway: Claude Code und Claude Desktop

**Claude Code** (Terminal, VS Code), einmal je Rechner:

```sh
claude mcp add --transport http --scope user digital-brain https://brain.example.de/api/mcp --header "Authorization: Bearer dbk_…"
claude mcp list     # zeigt „digital-brain: … Connected“
```

Für ein einzelnes Projekt stattdessen eine Datei `.mcp.json` im Projekt,
der Key kommt aus der Umgebungsvariable `DIGITAL_BRAIN_KEY` und gerät so
nicht ins Repository:

```json
{
  "mcpServers": {
    "digital-brain": {
      "type": "http",
      "url": "https://brain.example.de/api/mcp",
      "headers": { "Authorization": "Bearer ${DIGITAL_BRAIN_KEY}" }
    }
  }
}
```

**Claude Desktop** über `mcp-remote` (braucht Node.js): in
`claude_desktop_config.json` eintragen und Claude Desktop neu starten. Kein
Leerzeichen nach `Authorization:`.

```json
{
  "mcpServers": {
    "digital-brain": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://brain.example.de/api/mcp", "--header", "Authorization:${AUTH_HEADER}"],
      "env": { "AUTH_HEADER": "Bearer dbk_…" }
    }
  }
}
```

Die App muss dafür vom jeweiligen Rechner aus erreichbar sein, nicht aus
dem Internet. Für claude.ai im Browser und die Handy-App braucht es
dagegen das Gateway (unten).

## Was Digital Brain vom Gateway erwartet

| Punkt | Erwartung |
|---|---|
| Ziel | `POST https://<app>/api/mcp` (Streamable HTTP, zustandslos, Antworten als JSON). `GET`/`DELETE` → 405 — das Gateway darf keinen SSE-Strom und keine Sitzungskennung erwarten. |
| Anmeldung | `Authorization: Bearer <API-Key>`. Kein Key in der URL, kein Cookie. Jeder Aufruf prüft den Key neu (Widerruf, Ablauf, Sperre wirken sofort). |
| Origin | Ohne `Origin`-Kopfzeile immer erlaubt (Server-zu-Server). Reicht das Gateway einen `Origin` weiter, muss er erlaubt sein: die eigene Adresse (`AUTH_URL`), die **Adresse des Connectors** aus der Verwaltung bzw. `MCP_CONNECTOR_URL` (deren Origin gilt automatisch) oder ein Eintrag in `MCP_ALLOWED_ORIGINS` (kommagetrennt, z. B. `https://claude.ai`). Sonst 403. |
| Absender | Die Sperre nach Fehlversuchen (20 × 401 in 10 min → 429) zählt je Client-Adresse nach der einheitlichen Regel aus `lib/client-ip.ts`. Hinter Proxy **und** Gateway `TRUST_PROXY` auf die Zahl der Stationen setzen, die `X-Forwarded-For` anhängen (siehe unten). |
| Größe | Anfragen bis 1 MiB, für Keys mit Schreibrecht bis `MCP_MAX_UPLOAD_BYTES` × 4/3 + 1 MiB — Gateway und Proxy müssen so große Anfragen durchlassen. |
| Upload-Adressen | `request_file_upload` gibt eine Adresse unter der **eigenen** Adresse der App (`AUTH_URL` + `/api/mcp/upload/…`) zurück, nicht unter dem Gateway. Sie braucht einen Client mit Shell (Claude Code); claude.ai in der Cloud kann sie nicht nutzen und lädt Binärdateien nur über `url` (siehe [../komponenten/mcp.md](../komponenten/mcp.md#binärdateien)). |
| Antwort | `Cache-Control: no-store`; 401 mit `WWW-Authenticate: Bearer realm="digital-brain"` — das Gateway sollte bei 401 die OAuth-Anmeldung neu anstoßen (Key widerrufen/abgelaufen). |

## Schritt für Schritt

1. **Gateway betreiben** (eigenes Repository): öffentlich per HTTPS auf
   Port 443 erreichbar, Ziel-Adresse `https://<app>/api/mcp`. Die App selbst
   muss dafür nicht öffentlich sein, nur für das Gateway erreichbar.
2. **Adresse eintragen:** als Admin unter **Verwaltung → „Adresse des
   KI-Connectors“** die öffentliche Adresse des Gateways (nur `https://`, ohne
   Zugangsdaten) speichern. Leer lassen = Rückfall auf die Umgebungsvariable
   `MCP_CONNECTOR_URL` (Stack). Ein Wert in der App hat Vorrang. Die Adresse
   erscheint dann auf **Einstellungen → API-Keys** unter „claude.ai, Claude
   Desktop und Handy (Connector)“ zum Kopieren.
3. **Client-Adresse:** `TRUST_PROXY` setzen, wenn Anfragen über Proxys
   kommen — `1` für einen Reverse-Proxy, `2` für Gateway **und**
   Reverse-Proxy, sofern beide `X-Forwarded-For` anhängen. Dann zählt die
   Sperre nach Fehlversuchen je ursprünglichem Absender. Ohne Einstellung
   sieht die App nur die Adresse des letzten Proxys: Ein Client mit falschem
   Key in einer Schleife sperrte dann alle über das Gateway gleichzeitig
   aus (429). Zu hoch gesetzt, könnte ein Client seine Adresse selbst
   bestimmen — deshalb genau die Zahl der eigenen Stationen.
4. **Origin:** Lehnt die App Aufrufe des Gateways mit 403 „origin not
   allowed“ ab (Server-Log `[mcp] 403 fremder Origin …`), den gemeldeten
   Origin in `MCP_ALLOWED_ORIGINS` eintragen.
5. **API-Key anlegen** (Einstellungen → API-Keys), Scopes und ggf. das
   Transfer-Recht wählen, Key kopieren.
6. **Connector auf claude.ai anlegen:** Customize → Connectors → „+ Add“ →
   „Add custom connector“, Adresse aus Schritt 2. Beim Verbinden auf der
   Anmeldeseite des Gateways den Key einfügen. Danach steht der Connector
   auch in Claude Desktop und der Handy-App bereit; im Chat über „+“ bzw.
   das Werkzeug-Symbol einschalten.

## Fehlersuche

| Symptom | Ursache / Abhilfe |
|---|---|
| 401 bei jedem Aufruf | Key widerrufen/abgelaufen oder Gateway reicht `Authorization` nicht weiter; im Gateway neu anmelden |
| 403 „origin not allowed“ | Gateway schickt einen fremden `Origin` → in `MCP_ALLOWED_ORIGINS` eintragen |
| 429 für alle gleichzeitig | `TRUST_PROXY` fehlt bzw. zu klein — alle Anfragen zählen als ein Absender |
| 413 beim Hochladen | Größenlimit im Gateway oder Proxy zu klein |

## Nicht geprüft

Mangels Gateway in der Entwicklungsumgebung **nicht** real geprüft: der
OAuth-Ablauf mit claude.ai, welche Kopfzeilen (`Origin`,
`X-Forwarded-For`) das Gateway tatsächlich setzt und ob es SSE erwartet.
Geprüft sind nur die Seite der App (Tests: Origin des Connectors erlaubt,
Absender nach `TRUST_PROXY`, Einstellung in der Verwaltung, Anzeige auf der
API-Key-Seite).
