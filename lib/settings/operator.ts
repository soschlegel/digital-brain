/**
 * Betreiber der Instanz (Name, Kontakt, optional Anschrift) für die
 * öffentlichen Seiten /datenschutz und /nutzungsbedingungen.
 *
 * Gepflegt von Admins in der Verwaltung (InstanceSetting `legal.operator`),
 * bewusst nicht im Repository und nicht als Umgebungsvariable: Es sind
 * persönliche Angaben, die ohne Neustart änderbar sein sollen. Die Angaben
 * sind ÖFFENTLICH sichtbar (ohne Anmeldung) — die Verwaltung sagt das dazu.
 */
import { z } from "zod";

import { canAdministrate, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";

export const OPERATOR_KEY = "legal.operator";
export const OPERATOR_NAME_MAX = 200;
export const OPERATOR_ADDRESS_MAX = 500;

export type Operator = { name: string; email: string; address: string };

const operatorSchema = z.object({
  name: z.string().trim().max(OPERATOR_NAME_MAX, `Name: höchstens ${OPERATOR_NAME_MAX} Zeichen.`),
  email: z.union([z.literal(""), z.string().trim().max(254).email("Keine gültige E-Mail-Adresse.")]),
  address: z.string().trim().max(OPERATOR_ADDRESS_MAX, `Anschrift: höchstens ${OPERATOR_ADDRESS_MAX} Zeichen.`),
});

const EMPTY: Operator = { name: "", email: "", address: "" };

/** Gespeicherte Angaben; fehlende oder ungültige Werte ergeben leere Felder. */
export async function getOperator(db: Db = prisma): Promise<Operator> {
  const row = await db.instanceSetting.findUnique({ where: { key: OPERATOR_KEY } });
  const res = operatorSchema.safeParse(row?.value);
  return res.success ? res.data : EMPTY;
}

/** Setzt die Angaben (nur Admins über die Web-Sitzung). Alles leer = Einstellung entfernen. Im AuditLog. */
export async function setOperator(actor: Actor, raw: { name: string; email: string; address: string }): Promise<Operator> {
  if (actor.kind !== "session" || !canAdministrate(actor)) throw new AccessDeniedError();
  const res = operatorSchema.safeParse({ name: raw.name, email: raw.email.trim(), address: raw.address });
  if (!res.success) throw new ValidationError(res.error.issues[0]?.message ?? "Ungültige Angaben.");
  const value = res.data;
  const empty = !value.name && !value.email && !value.address;
  await prisma.$transaction(async (tx) => {
    if (empty) await tx.instanceSetting.deleteMany({ where: { key: OPERATOR_KEY } });
    else await tx.instanceSetting.upsert({ where: { key: OPERATOR_KEY }, create: { key: OPERATOR_KEY, value }, update: { value } });
    // Keine Inhalte ins Protokoll: nur, welche Felder gesetzt sind.
    await audit({ actor, action: "settings.operator", entityType: "InstanceSetting", entityId: OPERATOR_KEY, details: { name: Boolean(value.name), email: Boolean(value.email), address: Boolean(value.address) } }, tx);
  });
  return value;
}
