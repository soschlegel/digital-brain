/**
 * Instanzweiter Schalter „Posteingang (E-Mail per IMAP)“ (InstanceSetting
 * `mail.inbox.enabled`, Standard AUS). Aus = für Nutzer unsichtbar: kein
 * Menüpunkt, kein Reiter in den Einstellungen, die Seiten antworten 404 und
 * kein Dienst baut eine Verbindung auf.
 *
 * Nur Admins über die Web-Sitzung schalten (AuditLog). Ausschalten löscht
 * keine gespeicherten Zugangsdaten — sie werden nur nicht mehr benutzt.
 */
import { canAdministrate, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { AccessDeniedError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";

export const MAIL_INBOX_ENABLED_KEY = "mail.inbox.enabled";

export async function isMailInboxEnabled(db: Db = prisma): Promise<boolean> {
  const row = await db.instanceSetting.findUnique({ where: { key: MAIL_INBOX_ENABLED_KEY } });
  return row?.value === true;
}

/** Schaltet den Posteingang ein oder aus; liefert, ob sich etwas geändert hat. */
export async function setMailInboxEnabled(actor: Actor, enabled: boolean): Promise<boolean> {
  if (actor.kind !== "session" || !canAdministrate(actor)) throw new AccessDeniedError();
  return prisma.$transaction(async (tx) => {
    const before = await isMailInboxEnabled(tx);
    await tx.instanceSetting.upsert({
      where: { key: MAIL_INBOX_ENABLED_KEY },
      create: { key: MAIL_INBOX_ENABLED_KEY, value: enabled },
      update: { value: enabled },
    });
    await audit({ actor, action: "settings.mail_inbox", entityType: "InstanceSetting", entityId: MAIL_INBOX_ENABLED_KEY, details: { enabled } }, tx);
    return before !== enabled;
  });
}
