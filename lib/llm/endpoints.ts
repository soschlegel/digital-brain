/**
 * Verwaltung der LLM-Endpunkte — nur Admins über die Web-Sitzung
 * (`canAdministrate` aus lib/access). Der API-Schlüssel wird verschlüsselt
 * gespeichert (secret-box, Zweck "llm.endpoint"), nie zurück an den Browser
 * gegeben (nur „gesetzt/nicht gesetzt“) und nie protokolliert; das AuditLog
 * nennt nur, ob er gesetzt bzw. geändert wurde.
 */
import type { LlmEndpoint } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { canAdministrate, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { openSecret, sealSecret } from "@/lib/crypto/secret-box";
import { AccessDeniedError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

import { markEndpointFailure, markEndpointOk, recordUsage, usageByEndpoint, type EndpointUsage } from "./availability";
import { createLlmClient, type LlmClientDeps, type LlmTarget } from "./client";
import { normalizeBaseUrl } from "./url";

export const SECRET_PURPOSE = "llm.endpoint";
export const NAME_MAX = 80;
export const MODEL_MAX = 200;
export const API_KEY_MAX = 500;

function requireAdminSession(actor: Actor): void {
  if (actor.kind !== "session" || !canAdministrate(actor)) throw new AccessDeniedError();
}

export const endpointInput = z.object({
  name: z.string().trim().min(1, "Name fehlt.").max(NAME_MAX, `Name höchstens ${NAME_MAX} Zeichen.`),
  provider: z.enum(["OPENAI_COMPATIBLE", "ANTHROPIC"], { error: "Schnittstelle wählen." }),
  baseUrl: z.string().max(600),
  model: z
    .string()
    .trim()
    .min(1, "Modell fehlt.")
    .max(MODEL_MAX)
    .regex(/^[^\s\u0000-\u001f]+$/, "Modellname ohne Leerzeichen."),
  /** Leer = unverändert (beim Bearbeiten). */
  apiKey: z.string().max(API_KEY_MAX, "API-Schlüssel ist zu lang.").optional(),
  clearApiKey: z.boolean().optional(),
  location: z.enum(["LOCAL", "EXTERNAL"], { error: "Bitte angeben, ob der Endpunkt im eigenen Netz läuft." }),
  supportsVision: z.boolean().default(false),
  contextChars: z.number().int().min(2000, "Kontext mindestens 2000 Zeichen.").max(2_000_000),
  maxOutputTokens: z.number().int().min(64).max(128_000),
  timeoutSeconds: z.number().int().min(5).max(900),
  maxConcurrent: z.number().int().min(1).max(16),
  /** Fehlt = beim Anlegen eingeschaltet, beim Bearbeiten unverändert (dort schaltet `setEndpointEnabled`). */
  enabled: z.boolean().optional(),
  selectable: z.boolean(),
  /** Fähigkeit „Transkription“ (POST …/audio/transcriptions) — nur OpenAI-kompatibel. */
  supportsTranscription: z.boolean().default(false),
  /** Leer = `model`. */
  transcriptionModel: z
    .string()
    .trim()
    .max(MODEL_MAX)
    .regex(/^[^\s\u0000-\u001f]*$/, "Modellname ohne Leerzeichen.")
    .optional()
    .transform((v) => v || null),
  transcriptionMaxMb: z.number().int().min(1, "Größenlimit mindestens 1 MB.").max(2000).default(24),
}).refine((v) => !v.supportsTranscription || v.provider === "OPENAI_COMPATIBLE", {
  message: "Transkription gibt es nur bei OpenAI-kompatiblen Endpunkten.",
  path: ["supportsTranscription"],
});
export type EndpointInput = z.input<typeof endpointInput>;

function cleanKey(k: string | undefined): string | null {
  const t = k?.trim() ?? "";
  if (!t) return null;
  if (/[\s\u0000-\u001f]/.test(t)) throw new ValidationError("API-Schlüssel enthält Leer- oder Steuerzeichen.");
  return t;
}

function parse(raw: EndpointInput) {
  const input = endpointInput.parse(raw);
  let baseUrl: string;
  try {
    baseUrl = normalizeBaseUrl(input.baseUrl);
  } catch (err) {
    throw new ValidationError(err instanceof Error ? err.message : "Adresse ungültig.");
  }
  return { ...input, baseUrl };
}

/** Darstellung für die Oberfläche — ohne Schlüssel. */
export type EndpointView = Omit<LlmEndpoint, "apiKeyEnc"> & { hasApiKey: boolean; placeCount: number; usage: EndpointUsage | null };

function view(e: LlmEndpoint, placeCount: number, usage: EndpointView["usage"]): EndpointView {
  const { apiKeyEnc, ...rest } = e;
  return { ...rest, hasApiKey: Boolean(apiKeyEnc), placeCount, usage };
}

export async function listEndpoints(actor: Actor): Promise<EndpointView[]> {
  requireAdminSession(actor);
  const [rows, counts, usage] = await Promise.all([
    prisma.llmEndpoint.findMany({ orderBy: { name: "asc" } }),
    prisma.llmAssignment.groupBy({ by: ["endpointId"], _count: { _all: true }, where: { endpointId: { not: null } } }),
    usageByEndpoint(),
  ]);
  const byId = new Map(counts.map((c) => [c.endpointId, c._count._all]));
  return rows.map((r) => view(r, byId.get(r.id) ?? 0, usage.get(r.id) ?? null));
}

export async function getEndpoint(actor: Actor, id: string): Promise<EndpointView> {
  requireAdminSession(actor);
  const row = await prisma.llmEndpoint.findUnique({ where: { id } });
  if (!row) throw new NotFoundError("KI-Endpunkt nicht gefunden.");
  const count = await prisma.llmAssignment.count({ where: { endpointId: id } });
  return view(row, count, (await usageByEndpoint()).get(id) ?? null);
}

async function uniqueName(name: string, exceptId?: string): Promise<void> {
  const other = await prisma.llmEndpoint.findFirst({ where: { name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) } });
  if (other) throw new ConflictError("Es gibt schon einen KI-Endpunkt mit diesem Namen.");
}

export async function createEndpoint(actor: Actor, raw: EndpointInput): Promise<{ id: string }> {
  requireAdminSession(actor);
  const { apiKey, clearApiKey: _c, ...data } = parse(raw);
  await uniqueName(data.name);
  const key = cleanKey(apiKey);
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.llmEndpoint.create({ data: { ...data, enabled: data.enabled ?? true, apiKeyEnc: key ? sealSecret(key, SECRET_PURPOSE) : null } });
    await audit(
      { actor, action: "llm.endpoint.create", entityType: "LlmEndpoint", entityId: created.id, details: { name: data.name, provider: data.provider, location: data.location, apiKey: Boolean(key) } },
      tx,
    );
    return created;
  });
  return { id: row.id };
}

/**
 * Bearbeitet einen Endpunkt. Ändert sich das ZIEL (Adresse oder
 * Schnittstelle), stehen Orte in privaten Projekten, die ihn nutzen, danach
 * auf „keine KI-Auswertung“: Sonst könnte ein Admin, der private Inhalte
 * nicht sehen darf, den Endpunkt auf einen eigenen Server umbiegen und die
 * Inhalte über Kurzfassungen und Antworten abgreifen. Der Verwalter des
 * Ortes wählt danach bewusst neu. Liefert nur die Zahl (keine Namen).
 */
export async function updateEndpoint(actor: Actor, id: string, raw: EndpointInput): Promise<{ privatePlacesReset: number }> {
  requireAdminSession(actor);
  const { apiKey, clearApiKey, enabled, ...rest } = parse(raw);
  // Nur wenn angegeben: Sonst überschriebe ein länger offenes Formular den Schalter.
  const data = enabled === undefined ? rest : { ...rest, enabled };
  const before = await prisma.llmEndpoint.findUnique({ where: { id } });
  if (!before) throw new NotFoundError("KI-Endpunkt nicht gefunden.");
  await uniqueName(data.name, id);
  const key = cleanKey(apiKey);
  const apiKeyEnc = key ? sealSecret(key, SECRET_PURPOSE) : clearApiKey ? null : before.apiKeyEnc;
  // Neue Adresse, neues Modell oder neuer Schlüssel: alter Fehlerstand gilt nicht mehr.
  const reset = before.baseUrl !== data.baseUrl || before.model !== data.model || Boolean(key) || Boolean(clearApiKey) || before.provider !== data.provider;
  const retargeted = before.baseUrl !== data.baseUrl || before.provider !== data.provider;
  return prisma.$transaction(async (tx) => {
    await tx.llmEndpoint.update({ where: { id }, data: { ...data, apiKeyEnc, ...(reset ? { failureCount: 0, retryAfter: null } : {}) } });
    const privatePlacesReset = retargeted
      ? (
          await tx.llmAssignment.updateMany({
            where: { endpointId: id, project: { isPrivate: true } },
            data: { endpointId: null, answers: false, summaries: false, transcribe: false, suggestions: false, readImages: false, updatedById: actor.userId },
          })
        ).count
      : 0;
    const changed = (Object.keys(data) as Array<keyof typeof data>).filter((k) => String(before[k]) !== String(data[k]));
    await audit(
      {
        actor,
        action: "llm.endpoint.update",
        entityType: "LlmEndpoint",
        entityId: id,
        details: { changed, apiKey: key ? "neu" : clearApiKey ? "entfernt" : "unverändert", privatePlacesReset },
      },
      tx,
    );
    return { privatePlacesReset };
  });
}

/** Schalter an der Karte: Endpunkt ein- bzw. ausschalten, alles andere bleibt. Zuweisungen bleiben bestehen. */
export async function setEndpointEnabled(actor: Actor, id: string, enabled: boolean): Promise<void> {
  requireAdminSession(actor);
  const value = z.boolean().parse(enabled);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.llmEndpoint.updateMany({ where: { id }, data: { enabled: value } });
    if (count === 0) throw new NotFoundError("KI-Endpunkt nicht gefunden.");
    await audit({ actor, action: "llm.endpoint.update", entityType: "LlmEndpoint", entityId: id, details: { changed: ["enabled"], enabled: value } }, tx);
  });
}

/**
 * Löscht einen Endpunkt. Orte, die ihn nutzen, stehen danach ausdrücklich
 * auf „keine KI-Auswertung“ — ein Topic fällt so NICHT still auf den
 * Endpunkt seines Projekts zurück (Datenschutz-Zusage). Vorhandene
 * Kurzfassungen bleiben (Herkunft steht dabei).
 */
export async function deleteEndpoint(actor: Actor, id: string): Promise<{ places: number }> {
  requireAdminSession(actor);
  return prisma.$transaction(async (tx) => {
    const row = await tx.llmEndpoint.findUnique({ where: { id } });
    if (!row) throw new NotFoundError("KI-Endpunkt nicht gefunden.");
    const res = await tx.llmAssignment.updateMany({ where: { endpointId: id }, data: { endpointId: null, answers: false, summaries: false, transcribe: false, suggestions: false, readImages: false, updatedById: actor.userId } });
    await tx.llmEndpoint.delete({ where: { id } });
    await audit({ actor, action: "llm.endpoint.delete", entityType: "LlmEndpoint", entityId: id, details: { name: row.name, places: res.count } }, tx);
    return { places: res.count };
  });
}

/** Ziel für den Client mit entschlüsseltem Schlüssel — nur serverseitig, nie weitergeben. */
export function targetOf(e: Pick<LlmEndpoint, "provider" | "baseUrl" | "model" | "apiKeyEnc" | "timeoutSeconds" | "maxOutputTokens">): LlmTarget {
  return {
    provider: e.provider,
    baseUrl: e.baseUrl,
    model: e.model,
    apiKey: e.apiKeyEnc ? openSecret(e.apiKeyEnc, SECRET_PURPOSE) : null,
    timeoutMs: e.timeoutSeconds * 1000,
    maxOutputTokens: e.maxOutputTokens,
  };
}

/** „Verbindung testen“ (Admin): Meldung für die Oberfläche; aktualisiert Status und Verbrauch. */
export async function testEndpoint(actor: Actor, id: string, deps: LlmClientDeps = {}): Promise<{ ok: boolean; message: string }> {
  requireAdminSession(actor);
  const row = await prisma.llmEndpoint.findUnique({ where: { id } });
  if (!row) throw new NotFoundError("KI-Endpunkt nicht gefunden.");
  let target: LlmTarget;
  try {
    target = targetOf(row);
  } catch {
    return { ok: false, message: "Der gespeicherte API-Schlüssel lässt sich nicht entschlüsseln (AUTH_SECRET geändert?). Bitte neu eintragen." };
  }
  const res = await createLlmClient(target, deps).test();
  if (res.ok) await markEndpointOk(id);
  else if (res.error?.endpointLevel) await markEndpointFailure(id, res.error);
  else await prisma.llmEndpoint.update({ where: { id }, data: { lastErrorAt: new Date(), lastError: res.message.slice(0, 500) } });
  if (res.result || res.error) await recordUsage(id, "test", res.result?.usage ?? null);
  await audit({ actor, action: "llm.endpoint.test", entityType: "LlmEndpoint", entityId: id, details: { ok: res.ok } });
  return { ok: res.ok, message: res.message };
}

/** Gibt es eingerichtete Endpunkte, und welche Arten? (Datenschutzerklärung — ohne Namen.) */
export async function llmLegalState(): Promise<{ local: boolean; external: boolean }> {
  const rows = await prisma.llmEndpoint.groupBy({ by: ["location"], where: { enabled: true } });
  return { local: rows.some((r) => r.location === "LOCAL"), external: rows.some((r) => r.location === "EXTERNAL") };
}
