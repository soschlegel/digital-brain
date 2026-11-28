# Digital Brain

Persönliche Wissensablage mit semantischer Suche (RAG) — für Menschen über
eine Web-Oberfläche und für KI-Assistenten über MCP. Projekte mit Topics,
Notizen, Dateien, Grafiken (Mermaid, Excalidraw), Git-Repos und eine
Transfer-Ablage zwischen Geräten. Selbst gehostet als Docker-Stack.

Bauplan: [docs/architektur.md](docs/architektur.md) ·
Komponenten: [docs/komponenten/](docs/komponenten/README.md) ·
Arbeitsweise: [AGENTS.md](AGENTS.md)

## Lokal starten (Windows/PowerShell, Node 22+)

```powershell
copy .env.example .env          # AUTH_SECRET setzen (npx auth secret)
npm install
docker compose -f docker-compose.dev.yml up -d   # Postgres + pgvector auf Port 5433
npm run db:migrate              # Migrationen anwenden
npm run db:seed                 # Admin aus INITIAL_ADMIN_EMAIL anlegen
npm run dev                     # http://localhost:3000, Dev-Login mit der Admin-E-Mail
npm run worker                  # optional: Worker in einem zweiten Fenster
```

Prüfen:

```powershell
npm run typecheck; npm run lint; npm test   # DB-Tests nutzen TEST_DATABASE_URL
npm run build; npm start                    # Produktionsstart über server.ts
npm run test:e2e                            # Playwright, eigene DB und Port 3200
```

Betrieb (Portainer, Image von ghcr.io): Schritt für Schritt in
[docs/betrieb/portainer.md](docs/betrieb/portainer.md), Sichern und
Wiederherstellen in [docs/betrieb/sicherung.md](docs/betrieb/sicherung.md),
technische Details in [docs/komponenten/betrieb.md](docs/komponenten/betrieb.md).

## MCP einrichten (KI-Assistenten)

KI-Assistenten wie Claude greifen über das Model Context Protocol auf Suche,
Notizen, Dateien, Grafiken und Repos zu — mit genau den Rechten eines
API-Keys. Adresse: `<PUBLIC_URL>/api/mcp` (Streamable HTTP), Anmeldung im
Header `Authorization: Bearer dbk_…`.

1. **Key anlegen:** *Einstellungen → API-Keys*, Name (z. B. „Laptop – Claude
   Code“), Laufzeit und Projekte/Topics mit *Lesen* oder *Schreiben*. Der Key
   erscheint genau einmal; die Seite zeigt darunter den fertigen Befehl.
2. **Claude Code** (einmal je Rechner):

   ```powershell
   claude mcp add --transport http --scope user digital-brain https://brain.example.de/api/mcp --header "Authorization: Bearer dbk_…"
   claude mcp list    # digital-brain: … Connected
   ```

   Für ein einzelnes Projekt stattdessen eine `.mcp.json` mit dem Key aus
   einer Umgebungsvariable:

   ```json
   { "mcpServers": { "digital-brain": { "type": "http", "url": "https://brain.example.de/api/mcp",
       "headers": { "Authorization": "Bearer ${DIGITAL_BRAIN_KEY}" } } } }
   ```

3. **Claude Desktop** über [`mcp-remote`](https://www.npmjs.com/package/mcp-remote)
   (Beispiel auf der API-Key-Seite; Key in `env`, nicht in `args`).
4. **claude.ai, Claude Desktop und Handy-App** über einen *Custom Connector*
   (claude.ai → Customize → Connectors → „Add custom connector“). claude.ai
   ruft ihn aus der Cloud auf und meldet sich per OAuth an — dafür braucht es
   ein öffentlich erreichbares Gateway vor der App, das den Key auf seiner
   Anmeldeseite entgegennimmt und als Bearer-Header weiterreicht. Seine
   Adresse steht in `MCP_CONNECTOR_URL` und erscheint dann auf der
   API-Key-Seite.

Gut zu wissen: Ein Key mit nur *Lesen* bietet keine Schreibwerkzeuge an.
Löschen und Verwaltung (Projekte, Mitglieder, Keys) gehen nur in der
Oberfläche. Jede Änderung steht im Audit-Log (Kanal API-Key); Notizen,
Dateien und Grafiken behalten ältere Versionen. Widerrufen auf der
API-Key-Seite wirkt beim nächsten Aufruf. Reverse-Proxy: den
`Authorization`-Header durchreichen, `X-Forwarded-For` anhängen und Anfragen
an `/api/mcp` bis etwa 15 MB zulassen (Uploads). Werkzeuge und
Sicherheitsregeln: [docs/komponenten/mcp.md](docs/komponenten/mcp.md).
