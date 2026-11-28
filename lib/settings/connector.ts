/**
 * Adresse des claude.ai-Connectors (öffentliche Adresse des OAuth-Gateways
 * vor /api/mcp, siehe docs/betrieb/claude-connector.md).
 *
 * Gepflegt von Admins in der Verwaltung (InstanceSetting `mcp.connectorUrl`);
 * ohne Wert dort gilt als Rückfall die Umgebungsvariable MCP_CONNECTOR_URL.
 * Nur `https://` ohne Zugangsdaten — die Adresse wird Nutzern zum Kopieren
 * angezeigt und ihr Origin für /api/mcp erlaubt, also nie `javascript:`,
 * `data:` o. ä.
 *
 * Bewusst ohne next/* — der MCP-Handler und Tests nutzen sie direkt.
 */
import { z } from "zod";

import { canAdministrate, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";

export const CONNECTOR_URL_KEY = "mcp.connectorUrl";
export const CONNECTOR_URL_MAX = 500;

const connectorUrlSchema = z
  .string()
  .trim()
  .min(1, "Adresse fehlt.")
  .max(CONNECTOR_URL_MAX, `Höchstens ${CONNECTOR_URL_MAX} Zeichen.`)
  .transform((value, ctx) => {
    let u: URL;
    try {
      u = new URL(value);
    } catch {
      ctx.addIssue({ code: "custom", message: "Keine gültige Adresse." });
      return z.NEVER;
    }
    if (u.protocol !== "https:") {
      ctx.addIssue({ code: "custom", message: "Nur https://-Adressen sind erlaubt." });
      return z.NEVER;
    }
    if (u.username || u.password) {
      ctx.addIssue({ code: "custom", message: "Die Adresse darf keine Zugangsdaten enthalten." });
      return z.NEVER;
    }
    if (!u.hostname || /[\s<>"'`]/.test(value)) {
      ctx.addIssue({ code: "custom", message: "Keine gültige Adresse." });
      return z.NEVER;
    }
    return u.toString();
  });

/** Geprüfte, normalisierte Adresse oder ValidationError. */
export function parseConnectorUrl(raw: string): string {
  const res = connectorUrlSchema.safeParse(raw);
  if (!res.success) throw new ValidationError(res.error.issues[0]?.message ?? "Keine gültige Adresse.");
  return res.data;
}

/** Wie parseConnectorUrl, aber null statt Fehler (für Umgebung und gespeicherte Werte). */
export function connectorUrlOrNull(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const res = connectorUrlSchema.safeParse(raw);
  return res.success ? res.data : null;
}

/** Rückfall aus der Umgebung (MCP_CONNECTOR_URL), nur wenn gültig. */
export function envConnectorUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  return connectorUrlOrNull(env.MCP_CONNECTOR_URL);
}

/** In der Verwaltung gespeicherte Adresse oder null. */
export async function storedConnectorUrl(db: Db = prisma): Promise<string | null> {
  const row = await db.instanceSetting.findUnique({ where: { key: CONNECTOR_URL_KEY } });
  return connectorUrlOrNull(row?.value);
}

/** Wirksame Adresse: Einstellung der Verwaltung, sonst MCP_CONNECTOR_URL, sonst null. */
export async function effectiveConnectorUrl(env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  return (await storedConnectorUrl()) ?? envConnectorUrl(env);
}

/**
 * Setzt die Adresse (nur Admins über die Web-Sitzung). Leer = Einstellung
 * entfernen (dann gilt wieder MCP_CONNECTOR_URL). Im AuditLog.
 */
export async function setConnectorUrl(actor: Actor, raw: string): Promise<string | null> {
  if (actor.kind !== "session" || !canAdministrate(actor)) throw new AccessDeniedError();
  const value = raw.trim() ? parseConnectorUrl(raw) : null;
  await prisma.$transaction(async (tx) => {
    if (value === null) await tx.instanceSetting.deleteMany({ where: { key: CONNECTOR_URL_KEY } });
    else await tx.instanceSetting.upsert({ where: { key: CONNECTOR_URL_KEY }, create: { key: CONNECTOR_URL_KEY, value }, update: { value } });
    await audit({ actor, action: "settings.connector_url", entityType: "InstanceSetting", entityId: CONNECTOR_URL_KEY, details: { url: value } }, tx);
  });
  return value;
}
