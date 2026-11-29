"use server";

import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { disconnectGoogle, setCalendarTarget } from "@/lib/calendar/google/service";

export async function disconnectGoogleAction(_s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await disconnectGoogle(await requireActor());
    return {
      message: r.revoked
        ? "Getrennt — der Zugriff ist bei Google widerrufen."
        : "Getrennt. Google war nicht erreichbar: Entferne den Zugriff zur Sicherheit auch unter myaccount.google.com → Sicherheit → Drittanbieter-Zugriff.",
    };
  });
  revalidatePath("/einstellungen/kalender");
  return res;
}

/** Zielkalender je Ort (leer = keiner bzw. beim Topic: Vorgabe des Projekts). */
export async function setCalendarTargetAction(place: { projectId: string; topicId: string | null }, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const calendarId = field(form, "calendarId");
    await setCalendarTarget(await requireActor(), place, calendarId || null);
    return { message: calendarId ? "Gespeichert." : "Entfernt." };
  });
  revalidatePath("/", "layout");
  return res;
}
