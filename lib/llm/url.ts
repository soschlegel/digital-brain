/**
 * Adressen der LLM-Endpunkte. Anders als beim Abruf von Link-Zielseiten
 * (lib/bookmarks/fetch-http.ts) sind Adressen im eigenen Netz hier gewollt —
 * der Zweck ist ja der Rechner im Heimnetz. Deshalb KEIN SSRF-Filter, aber:
 * nur http/https, keine Zugangsdaten in der Adresse, kein Query/Fragment.
 * Eingeben darf sie nur ein Admin (lib/llm/endpoints.ts).
 */
import type { LlmProvider } from "@/lib/generated/prisma/client";

export const BASE_URL_MAX = 500;

/** Prüft und normalisiert die Basisadresse; wirft mit verständlicher Meldung. */
export function normalizeBaseUrl(raw: string): string {
  const text = raw.trim();
  if (!text) throw new Error("Adresse fehlt.");
  if (text.length > BASE_URL_MAX) throw new Error("Adresse ist zu lang.");
  if (/[\s\u0000-\u001f]/.test(text)) throw new Error("Adresse enthält Leer- oder Steuerzeichen.");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error("Keine gültige Adresse (Beispiel: http://rechner:11434/v1).");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Nur http:// oder https:// ist erlaubt.");
  if (url.username || url.password) throw new Error("Zugangsdaten gehören nicht in die Adresse, sondern ins Feld API-Schlüssel.");
  if (url.search || url.hash) throw new Error("Die Adresse darf keine Parameter (?…) oder Anker (#…) enthalten.");
  if (!url.hostname) throw new Error("Adresse ohne Rechnernamen.");
  return url.toString().replace(/\/+$/, "");
}

/**
 * Pfad an die Basisadresse hängen. Endet sie schon auf eine Versionsangabe
 * (`/v1`, `/openai/v1` …), wird nur der Rest angehängt — so passen sowohl
 * „http://rechner:11434“ als auch „http://rechner:11434/v1“.
 */
export function endpointUrl(baseUrl: string, path: "chat/completions" | "models" | "messages" | "audio/transcriptions"): string {
  const base = baseUrl.replace(/\/+$/, "");
  return /\/v\d+(?:beta)?$/i.test(base) ? `${base}/${path}` : `${base}/v1/${path}`;
}

export function chatUrl(provider: LlmProvider, baseUrl: string): string {
  return endpointUrl(baseUrl, provider === "ANTHROPIC" ? "messages" : "chat/completions");
}

/** Host für Anzeigen und Protokolle (ohne Pfad). */
export function displayHost(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return "?";
  }
}
