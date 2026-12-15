/**
 * Instanzweiter Schalter „Öffentliche Teilen-Links“ (InstanceSetting
 * `publicShares.enabled`, **Standard aus**).
 *
 * Aus: Die Funktion ist unsichtbar (kein Punkt im Menü „Mehr“, kein
 * Hauptmenüpunkt „Freigaben“, `/freigaben` 404), anlegen geht nicht, und JEDER vorhandene Link antwortet
 * mit derselben 404 wie ein unbekannter. Die Links bleiben gespeichert und
 * gelten nach dem Wiedereinschalten wieder (sofern nicht abgelaufen oder
 * widerrufen) — das sagt die Administration ausdrücklich.
 *
 * Nur Admins über die Web-Sitzung, mit AuditLog; nie per API-Key.
 */
import { canAdministrate, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { AccessDeniedError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";

export const PUBLIC_SHARES_ENABLED_KEY = "publicShares.enabled";

export async function isPublicSharingEnabled(db: Db = prisma): Promise<boolean> {
  const row = await db.instanceSetting.findUnique({ where: { key: PUBLIC_SHARES_ENABLED_KEY } });
  return row?.value === true;
}

/** Schaltet die Funktion ein oder aus; liefert, ob sich etwas geändert hat. */
export async function setPublicSharingEnabled(actor: Actor, enabled: boolean): Promise<boolean> {
  if (actor.kind !== "session" || !canAdministrate(actor)) throw new AccessDeniedError();
  if (typeof enabled !== "boolean") throw new AccessDeniedError();
  return prisma.$transaction(async (tx) => {
    const before = await isPublicSharingEnabled(tx);
    await tx.instanceSetting.upsert({
      where: { key: PUBLIC_SHARES_ENABLED_KEY },
      create: { key: PUBLIC_SHARES_ENABLED_KEY, value: enabled },
      update: { value: enabled },
    });
    await audit({ actor, action: "settings.public_shares", entityType: "InstanceSetting", entityId: PUBLIC_SHARES_ENABLED_KEY, details: { enabled } }, tx);
    return before !== enabled;
  });
}

/**
 * Soll der Hinweis „Öffentlich teilen ist ausgeschaltet“ erscheinen? Nur für
 * Administratoren (Entscheidung `canAdministrate`), solange der Schalter aus
 * ist: Sie finden die Einstellung sonst nicht, weil die Funktion unsichtbar
 * ist. Alle anderen sehen weiterhin nichts.
 */
export async function showPublicSharingOffHint(actor: Actor, db: Db = prisma): Promise<boolean> {
  if (!canAdministrate(actor)) return false;
  return !(await isPublicSharingEnabled(db));
}
