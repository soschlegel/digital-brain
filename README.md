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
