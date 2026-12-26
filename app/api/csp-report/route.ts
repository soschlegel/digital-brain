/**
 * Empfang von CSP-Verstößen (`report-uri`), nur wenn `CSP_REPORT=log`
 * gesetzt ist (Fehlersuche, E2E-Lauf). Schreibt je Verstoß eine Zeile ins
 * Server-Log — nie den ganzen Bericht, Felder gekürzt; gleiche Zeilen nur
 * einmal je Stunde und höchstens 500 verschiedene, damit eine Seite mit
 * vielen Verstößen das Log nicht flutet. Ohne Schalter 404.
 */
import { cspReportEnabled, summarizeCspReport } from "@/lib/csp";
import { PayloadTooLargeError } from "@/lib/errors";
import { readBodyLimited } from "@/lib/http/body";

export const dynamic = "force-dynamic";

const MAX_BYTES = 16 * 1024;
const seen = new Set<string>();
let resetAt = 0;

export async function POST(req: Request) {
  if (!cspReportEnabled()) return new Response(null, { status: 404 });
  let text = "";
  try {
    text = (await readBodyLimited(req, MAX_BYTES)).toString("utf8");
  } catch (err) {
    // Leerer oder abgebrochener Rumpf: nichts zu melden.
    if (err instanceof PayloadTooLargeError) return new Response(null, { status: 413 });
  }
  const line = summarizeCspReport(text);
  if (Date.now() > resetAt) {
    seen.clear();
    resetAt = Date.now() + 3_600_000;
  }
  if (line && !seen.has(line) && seen.size < 500) {
    seen.add(line);
    console.error(`[csp] ${line}`);
  }
  return new Response(null, { status: 204 });
}
