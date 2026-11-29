/**
 * Rücksprung von Google nach der Zustimmung (`<PUBLIC_URL>/api/kalender/google/callback`,
 * muss bei Google als Weiterleitungs-URI eingetragen sein). Prüft `state`,
 * tauscht den Code (PKCE) und speichert das Refresh-Token verschlüsselt.
 * Ergebnis als feste Kennung in der Adresse, nie als freier Text.
 */
import { getSessionActor } from "@/lib/auth/session";
import { finishGoogleConnect } from "@/lib/calendar/google/service";
import { relativeRedirect } from "@/lib/http/relative-redirect";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const actor = await getSessionActor();
  if (!actor) return relativeRedirect("/login?ziel=%2Feinstellungen%2Fkalender");
  const q = new URL(req.url).searchParams;
  const r = await finishGoogleConnect(actor, { code: q.get("code"), state: q.get("state"), error: q.get("error") });
  return relativeRedirect(r.ok ? "/einstellungen/kalender?verbunden=1" : `/einstellungen/kalender?fehler=${r.code}`, 303);
}
