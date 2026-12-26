/**
 * .ics-Download eines bestätigten Termins (neutraler Weg für beliebige
 * Kalender-Apps). GET /api/kalender/ics?title=&date=&allDay=1|0&time=&dur=&desc=&url=
 * Nur angemeldet (kein offener Datei-Generator); erzeugt die Datei aus den
 * Angaben des Bestätigungsdialogs — kein Abruf fremder Adressen.
 */
import { randomUUID } from "node:crypto";

import { requireActor } from "@/lib/auth/session";
import { calendarEventSchema, icsFile, icsFileName } from "@/lib/calendar/event";
import { apiError } from "@/lib/http/response";
import { publicBaseUrl } from "@/mcp/context";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireActor();
    const q = new URL(req.url).searchParams;
    const allDay = q.get("allDay") === "1";
    const ev = calendarEventSchema.parse({
      title: q.get("title") ?? "",
      date: q.get("date") ?? "",
      allDay,
      startTime: allDay ? undefined : (q.get("time") ?? undefined),
      durationMinutes: q.get("dur") ? Number(q.get("dur")) : undefined,
      description: q.get("desc") ?? "",
    });
    // Nur Adressen dieser App in URL: (Rücksprung zur Notiz).
    const base = publicBaseUrl();
    const url = q.get("url");
    const safeUrl = url && base && url.startsWith(`${base}/`) && !/[\s<>"]/.test(url) ? url : undefined;
    const body = icsFile(ev, { uid: `${randomUUID()}@digital-brain`, url: safeUrl });
    const name = icsFileName(ev);
    return new Response(body, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="termin.ics"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return apiError(err);
  }
}
