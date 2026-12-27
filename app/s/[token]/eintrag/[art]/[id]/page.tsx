/**
 * Ein Eintrag eines öffentlich geteilten Topics:
 * /s/<token>/eintrag/<notiz|link|datei|grafik>/<id> (ohne Anmeldung, in
 * PUBLIC_PATHS von proxy.ts). Ob ihn die Freigabe jetzt zeigt, entscheidet
 * `resolvePublicEntry` bei jeder Anfrage; sonst dieselbe 404 wie bei einem
 * unbekannten Link. Fehlt das Passwort, geht es zum Formular auf /s/<token>.
 * Kopfzeilen wie dort (next.config.mjs für /s/…).
 */
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { PublicEntry } from "@/components/shares/public-entry";
import { clientIpFromRequest } from "@/lib/client-ip";
import { shareKindOfSegment } from "@/lib/shares/kinds";
import { loadTopic, recordPublicAccess, resolvePublicEntry } from "@/lib/shares/public";
import { SHARE_ACCESS_COOKIE } from "@/lib/shares/token";

import { metadata as shareMetadata } from "../../../page";

export const dynamic = "force-dynamic";
export const metadata = shareMetadata;

export default async function PublicShareEntryPage({ params }: { params: Promise<{ token: string; art: string; id: string }> }) {
  const [{ token, art, id }, cookieStore, headerList] = await Promise.all([params, cookies(), headers()]);
  const type = shareKindOfSegment(art);
  if (!type || type === "TOPIC") notFound();
  const view = await resolvePublicEntry(token, cookieStore.get(SHARE_ACCESS_COOKIE)?.value, type, id, clientIpFromRequest({ headers: headerList }));
  if (view.state === "missing") notFound();
  if (view.state === "password") redirect(`/s/${token}`);
  const topic = await loadTopic(view.share);
  await recordPublicAccess(view.share.id);
  return <PublicEntry token={token} view={view} back={{ href: `/s/${token}`, title: topic?.name ?? "Übersicht" }} />;
}
