/**
 * Instanzweiter Schalter „Zielseiten gespeicherter Links abrufen“
 * (InstanceSetting `bookmarks.fetch.enabled`, Standard AUS).
 *
 * Nur Admins über die Web-Sitzung schalten (wie die übrigen Einstellungen
 * der Administration), mit AuditLog. Einschalten reiht den Bestand ein: alle
 * noch nie abgerufenen Links, gedrosselt (lib/bookmarks/fetch.ts).
 * Ausschalten stoppt neue Abrufe sofort (der Worker prüft den Schalter vor
 * jedem Abruf); schon gespeicherter Seitentext bleibt erhalten.
 *
 * Bewusst KEIN Zugriff über API-Keys: Der Schalter bestimmt, ob der Server
 * ins Internet geht — das ist Verwaltung der Instanz.
 */
import { canAdministrate, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { AccessDeniedError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";

export const BOOKMARK_FETCH_ENABLED_KEY = "bookmarks.fetch.enabled";

export async function isBookmarkFetchEnabled(db: Db = prisma): Promise<boolean> {
  const row = await db.instanceSetting.findUnique({ where: { key: BOOKMARK_FETCH_ENABLED_KEY } });
  return row?.value === true;
}

/**
 * Schaltet den Abruf ein oder aus. Liefert, ob sich etwas geändert hat; der
 * Bestandsabruf wird vom Aufrufer (`setBookmarkFetch` in ./fetch.ts)
 * eingestellt, damit diese Datei ohne Warteschlange auskommt.
 */
export async function writeBookmarkFetchEnabled(actor: Actor, enabled: boolean): Promise<boolean> {
  if (actor.kind !== "session" || !canAdministrate(actor)) throw new AccessDeniedError();
  return prisma.$transaction(async (tx) => {
    const before = await isBookmarkFetchEnabled(tx);
    await tx.instanceSetting.upsert({
      where: { key: BOOKMARK_FETCH_ENABLED_KEY },
      create: { key: BOOKMARK_FETCH_ENABLED_KEY, value: enabled },
      update: { value: enabled },
    });
    await audit({ actor, action: "settings.bookmark_fetch", entityType: "InstanceSetting", entityId: BOOKMARK_FETCH_ENABLED_KEY, details: { enabled } }, tx);
    return before !== enabled;
  });
}
