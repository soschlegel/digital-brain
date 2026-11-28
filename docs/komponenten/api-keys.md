# API-Keys

**Zweck:** Persönliche Schlüssel für MCP und Git-HTTP, beschränkt auf
Projekte/Topics.

**Verhalten**
- Format `dbk_<12 Hex>_<43 Zeichen>`; gespeichert werden nur `prefix` und
  SHA-256 (`hash`), Klartext wird genau einmal angezeigt
  (`lib/auth/api-key-format.ts`).
- Anlegen unter „Einstellungen → API-Keys“: Name, Laufzeit (30/90/365 Tage,
  unbegrenzt), Scopes je Projekt oder Topic mit `READ`/`WRITE`. Nur Ziele,
  die der Nutzer selbst mindestens lesen darf. Dazu das **Transfer-Recht**
  (aus / ablegen / lesen und ablegen, Standard aus, Spalte
  `transferAccess`), unabhängig von den Scopes. Mindestens ein Scope oder
  ein Transfer-Recht. Die Liste zeigt Scopes und Transfer-Recht.
- Widerrufen setzt `revokedAt`; Liste zeigt letzte Nutzung.
- `actorFromApiKey(token)` (`lib/auth/api-keys.ts`) prüft Format, Hash
  (konstante Zeit), Ablauf, Widerruf, Sperre des Nutzers, schreibt
  `lastUsedAt` (höchstens minütlich) und liefert einen `Actor` mit Scopes.
  `bearerToken(header)` liest `Authorization: Bearer …`.
- Datenbank: CHECK „genau Projekt oder Topic“, je Key und Ziel höchstens
  ein Scope (Teilindizes).
- Verwaltung nur über Web-Sitzung; Anlegen/Widerrufen im AuditLog.

**Tests:** `tests/auth/auth-pure.test.ts`, `tests/db/access.db.test.ts`,
`e2e/api-keys.spec.ts`, `tests/db/mcp.db.test.ts` (Keys am MCP-Endpunkt).

**MCP:** Die API-Key-Seite zeigt den Abschnitt „Mit KI-Assistenten verbinden“
(MCP-Adresse, Beispiele, Adresse des claude.ai-Connectors aus der Verwaltung
bzw. `MCP_CONNECTOR_URL`) und nach dem Anlegen den fertigen Befehl für Claude
Code — siehe [mcp.md](mcp.md).
