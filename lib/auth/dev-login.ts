/**
 * Darf der Dev-Login (Anmeldung nur per E-Mail, ohne Passwort) eine Anmeldung
 * annehmen? Nur wenn ENABLE_DEV_LOGIN=true UND:
 *
 * - außerhalb von NODE_ENV=production (Dev-Server, Tests), oder
 * - im Produktions-Build für die E2E-Tests (scripts/e2e.mjs). Dafür müssen
 *   BEIDE Bedingungen gelten: `E2E_PRODUCTION_DEV_LOGIN=e2e-only` und der
 *   Datenbankname aus DATABASE_URL endet auf `_e2e` oder `_test`.
 *
 * Der Produktivstack setzt ENABLE_DEV_LOGIN=false und hat keine solche
 * Datenbank. `env` nur für Tests austauschbar.
 */
export function devLoginAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.ENABLE_DEV_LOGIN !== "true") return false;
  if (env.NODE_ENV !== "production") return true;
  if (env.E2E_PRODUCTION_DEV_LOGIN !== "e2e-only") return false;
  return isTestDatabase(env.DATABASE_URL);
}

export function isTestDatabase(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
    return /^[A-Za-z0-9_]+_(e2e|test)$/.test(name);
  } catch {
    return false;
  }
}
