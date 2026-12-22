/**
 * Teilen mit festem Eingang (docs/komponenten/schnelleingang.md): Das
 * Geteilte landet ohne Bestätigungsseite im Eingang — über genau den Weg,
 * den „In ein Projekt oder Topic“ auf /teilen/<id> nimmt (`shareToPlace`:
 * Adresse → Link mit Titelwahl, Text → Notiz, Dateien → Dateien). Rechte
 * prüfen die Dienste über lib/access.
 *
 * Sicherheit: Der POST an /api/teilen kommt vom Betriebssystem, ohne
 * Herkunftsprüfung. Bisher speicherte er deshalb nichts Dauerhaftes. Direkt
 * gesichert wird jetzt nur, wenn der Browser die Anfrage selbst ausgelöst
 * hat (`Sec-Fetch-Site: none`, so startet ein Teilen-Ziel) oder sie von der
 * eigenen Herkunft kommt — ein fremdes Formular trägt `cross-site` bzw.
 * `same-site` und landet wie bisher auf der Bestätigungsseite. Dazu
 * bleiben SameSite=Lax, Bindung an Sitzung und Anfragegrenze.
 */
import type { Actor } from "@/lib/access/types";
import { isAppError } from "@/lib/errors";
import { shareToPlace } from "@/lib/share/service";
import { loadShare, saveShareMeta, type ShareOwner } from "@/lib/share/staging";

import type { CaptureRef } from "./service";

/** Nur Anfragen, die der Browser selbst bzw. die eigene Seite ausgelöst hat, dürfen ohne Bestätigung speichern. */
export function directShareAllowed(secFetchSite: string | null): boolean {
  return secFetchSite === "none" || secFetchSite === "same-origin";
}

export type DirectShareResult = { ok: true; refs: CaptureRef[]; duplicate: boolean } | { ok: false; message: string };

/**
 * Das Geteilte (`id`, schon in der Zwischenablage) in den Eingang legen.
 * Scheitert es, bleibt die Zwischenablage stehen (schon Übernommenes ist
 * vermerkt, nichts doppelt), und die Meldung steht für die Bestätigungsseite
 * bereit — nichts geht verloren.
 */
export async function shareToInbox(actor: Actor, owner: ShareOwner, id: string, target: string): Promise<DirectShareResult> {
  try {
    const r = await shareToPlace(actor, owner, id, { target });
    if (r.kind === "link") return { ok: true, refs: [{ kind: "link", id: r.bookmarkId }], duplicate: r.duplicate };
    const refs: CaptureRef[] = [];
    if (r.noteId) refs.push({ kind: "note", id: r.noteId });
    for (const f of r.fileIds) refs.push({ kind: "file", id: f });
    return { ok: true, refs, duplicate: false };
  } catch (err) {
    const message = isAppError(err) ? err.message : "Unerwarteter Fehler.";
    if (!isAppError(err)) console.error("[teilen] direkt in den Eingang fehlgeschlagen:", err);
    const meta = await loadShare(owner, id).catch(() => null);
    if (meta) {
      meta.directError = message.slice(0, 300);
      await saveShareMeta(meta).catch(() => undefined);
    }
    return { ok: false, message };
  }
}
