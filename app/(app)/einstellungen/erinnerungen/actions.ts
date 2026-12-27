"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { removeMyDevice, savePushSubscription, sendTestNotification, type SubscriptionInput } from "@/lib/push/subscriptions";
import { testMessage } from "@/lib/reminders/plan";
import { setPlaceMuted, setReminderPrefs } from "@/lib/reminders/settings";

/**
 * Server Actions der Seite „Einstellungen → Erinnerungen“. Sie lesen nur
 * Eingaben und rufen die Dienste (lib/push, lib/reminders); die prüfen
 * Sitzung und Eingaben (zod).
 */

const PAGE = "/einstellungen/erinnerungen";

/** Abo dieses Geräts speichern (nach `pushManager.subscribe` im Browser). */
export async function registerPushAction(sub: SubscriptionInput): Promise<ActionState> {
  const res = await runAction(async () => {
    const ua = (await headers()).get("user-agent");
    await savePushSubscription(await requireActor(), sub, ua);
    return { message: "Push ist auf diesem Gerät eingeschaltet." };
  });
  revalidatePath(PAGE);
  return res;
}

/** „Push auf diesem Gerät aus“: Abo dieses Browsers entfernen. */
export async function unregisterPushAction(endpoint: string): Promise<ActionState> {
  const res = await runAction(async () => {
    await removeMyDevice(await requireActor(), { endpoint });
    return { message: "Push ist auf diesem Gerät ausgeschaltet." };
  });
  revalidatePath(PAGE);
  return res;
}

export async function removeDeviceAction(id: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await removeMyDevice(await requireActor(), { id });
    return { message: "Gerät entfernt." };
  });
  revalidatePath(PAGE);
  return res;
}

export async function testPushAction(id: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await sendTestNotification(await requireActor(), id, testMessage());
    return r.ok ? { message: r.message } : { ok: false, error: r.message };
  });
  // Nur bei Erfolg neu laden: Ein abgelaufenes Gerät ist dann schon gelöscht,
  // seine Zeile (samt Meldung, warum) bliebe sonst nicht stehen.
  if (res.ok) revalidatePath(PAGE);
  return res;
}

export async function savePrefsAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await setReminderPrefs(await requireActor(), {
      dailyTime: field(form, "dailyTime"),
      leadMinutes: Number(field(form, "leadMinutes")),
      quietStart: field(form, "quietStart"),
      quietEnd: field(form, "quietEnd"),
    });
    return { message: "Gespeichert." };
  });
  // Zähler und „Heute“ hängen an den Einstellungen.
  revalidatePath("/", "layout");
  return res;
}

const switchKey = z.enum(["showContent", "includeUnassigned", "appBadge"]);

/** Einen der Schalter unter „Wann und wie“ umstellen (Zeiten bleiben, wie sie sind). */
export async function setReminderSwitchAction(key: z.infer<typeof switchKey>, on: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setReminderPrefs(await requireActor(), { [switchKey.parse(key)]: on });
  });
  revalidatePath("/", "layout");
  return res;
}

export async function setMuteAction(key: string, muted: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setPlaceMuted(await requireActor(), key, muted);
    return { message: muted ? "Hier wird nicht mehr erinnert." : "Hier wird wieder erinnert." };
  });
  revalidatePath("/", "layout");
  return res;
}
