# Betrieb — Wegweiser

Anleitungen für den Betreiber einer Installation: einrichten, absichern,
aktualisieren, sichern, Fehler finden. Für Anwender gibt es die Hilfe in
der App (Quelle: [../anwender/](../anwender/README.md)), für Entwickler
[../architektur.md](../architektur.md) und
[../komponenten/](../komponenten/README.md).

## Was will ich tun?

| Ich will … | Datei |
|---|---|
| Digital Brain zum ersten Mal installieren | [portainer.md](portainer.md) (Schritt 1 bis 7) |
| die Anmeldung über GitHub oder Google einrichten | [zugangsdaten.md](zugangsdaten.md#3-anmeldung-über-github) |
| wissen, welche Variable was bewirkt und was Pflicht ist | [variablen.md](variablen.md) |
| den Reverse-Proxy (Caddy, nginx, Synology, Traefik) einrichten | [reverse-proxy.md](reverse-proxy.md) |
| verstehen, was `TRUST_PROXY`, `APP_PORT`, `APP_BIND`, `PUBLIC_URL` tun | [reverse-proxy.md](reverse-proxy.md#die-variablen-dazu) |
| ein neues Release einspielen (von Hand oder am Handy) | [portainer.md](portainer.md#8-aktualisieren) |
| Releases automatisch einspielen lassen (GitOps, Branch `deploy`) | [portainer.md](portainer.md#automatisch-aktualisieren-branch-deploy) |
| herausfinden, wo in Portainer die Git-Einstellungen sind | [portainer.md](portainer.md#wo-die-knöpfe-sind) |
| sichern und eine Sicherung zurückspielen | [sicherung.md](sicherung.md) |
| einen Fehler beheben (Anmeldung, 502, Portainer-Meldungen, Worker) | [fehlersuche.md](fehlersuche.md) |
| Logs finden und die Gesundheit prüfen | [fehlersuche.md](fehlersuche.md#werkzeuge) |
| Claude Code oder Claude Desktop anbinden | [claude-connector.md](claude-connector.md#ohne-gateway-claude-code-und-claude-desktop) |
| claude.ai im Browser und die Claude-App am Handy anbinden | [claude-connector.md](claude-connector.md) |
| einen API-Key für KI-Assistenten oder Git anlegen | [zugangsdaten.md](zugangsdaten.md#6-api-keys-für-mcp-und-git) |
| Termine direkt in Google Kalender eintragen lassen | [zugangsdaten.md](zugangsdaten.md#9-google-kalender) |
| wissen, wohin der Server für Push-Erinnerungen verbindet, oder „keine Mitteilungen“ klären | [fehlersuche.md](fehlersuche.md#erinnerungen-push-mitteilungen) |
| ein lokales Sprachmodell (Ollama, LM Studio) als KI-Endpunkt einrichten | [lokales-llm.md](lokales-llm.md) |
| Audio und Video auf dem Server transkribieren (Modell, Speicher, CPU) | [transkription.md](transkription.md) |
| einen Whisper-Endpunkt auf dem Arbeitsrechner für die Transkription einrichten | [whisper-endpunkt.md](whisper-endpunkt.md) |
| Claude (Anthropic-API) als KI-Endpunkt einrichten | [zugangsdaten.md](zugangsdaten.md#11-claude-als-ki-endpunkt-anthropic-api) |
| wissen, wohin die „Sicherung nach GitHub“ verbindet, oder ihre Fehler klären | [fehlersuche.md](fehlersuche.md#sicherung-nach-github) |
| ein privates GitHub-Repository spiegeln | [zugangsdaten.md](zugangsdaten.md#7-token-für-spiegel-privater-repositories) |
| ein Geheimnis austauschen, weil es kompromittiert ist | [zugangsdaten.md](zugangsdaten.md#wenn-etwas-kompromittiert-ist) |
| wissen, welche Sicherheitsmeldungen von `npm audit` die App betreffen | [abhaengigkeiten.md](abhaengigkeiten.md) |

## Die Dateien

| Datei | Inhalt |
|---|---|
| [portainer.md](portainer.md) | Installation Schritt für Schritt, erster Admin, MFA, Aktualisieren (von Hand, automatisch, am Handy), Umstieg von älteren Stacks |
| [variablen.md](variablen.md) | Alle Variablen des Stacks mit Standard, Pflicht und Wirkung |
| [reverse-proxy.md](reverse-proxy.md) | Anforderungen an den Proxy, `PUBLIC_URL`, `APP_PORT`/`APP_BIND`, `TRUST_PROXY`, Beispiele für Caddy, nginx, Synology, Traefik |
| [zugangsdaten.md](zugangsdaten.md) | Alle Geheimnisse und Tokens: Datenbank, `AUTH_SECRET`, GitHub, Google, ghcr.io, API-Keys, Spiegel-Tokens, Notfälle |
| [lokales-llm.md](lokales-llm.md) | Lokales Sprachmodell unter Windows (Ollama, LM Studio): installieren, im Heimnetz freigeben, Firewall, vom NAS testen, in der App eintragen |
| [transkription.md](transkription.md) | Transkription auf dem Server: Anforderungen, Modelle, Speicherort, Variablen, Imagegröße |
| [whisper-endpunkt.md](whisper-endpunkt.md) | Whisper-kompatiblen Endpunkt (speaches) auf einem Rechner im Heimnetz einrichten und eintragen |
| [sicherung.md](sicherung.md) | Was der Stack sichert, was der Host sichern muss, Wiederherstellen, `AUTH_SECRET` verloren |
| [fehlersuche.md](fehlersuche.md) | Logs, Gesundheit, Fehlerbilder mit Ursache und Abhilfe |
| [claude-connector.md](claude-connector.md) | Claude Code, Claude Desktop, claude.ai-Connector über ein OAuth-Gateway |
| [abhaengigkeiten.md](abhaengigkeiten.md) | Lagebild der Abhängigkeiten und Sicherheitsmeldungen |

## Der Stack auf einen Blick

```mermaid
flowchart LR
  subgraph Internet
    U[Browser, Handy-App, Git, KI-Assistent]
  end
  subgraph Host
    P[Reverse-Proxy<br/>TLS]
    subgraph Stack["Stack digitalbrain"]
      A[app<br/>Web, API, MCP, Git, WebSocket]
      W[worker<br/>Indexieren, Spiegel, Aufräumen]
      D[(db<br/>Postgres + pgvector)]
      B[backup<br/>Dumps]
    end
    F["DATA_ROOT<br/>postgres/ app/ backups/"]
  end
  U -- https --> P -- http --> A
  A --> D
  W --> D
  B --> D
  A --- F
  W --- F
  B --- F
  D --- F
```

Grundregeln:

- **Geheimnisse** (`AUTH_SECRET`, `POSTGRES_PASSWORD`, OAuth-Secrets) stehen
  nur in den Variablen des Stacks, nie im Repository.
- **`AUTH_SECRET` nie ändern** und getrennt sichern.
- **Gesichert** werden `DATA_ROOT/backups`, `DATA_ROOT/app` und
  `AUTH_SECRET`.
- **`main` ist Produktion**: Jeder Merge baut ein neues Image.
