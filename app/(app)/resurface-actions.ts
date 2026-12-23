"use server";

import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { clearResurface, setResurface, type ResurfaceSourceType, type ResurfaceWhen } from "@/lib/resurface/service";

/**
 * Server Actions „Später wieder zeigen“ (lib/resurface): lesen nur das
 * Formular; Rechte (Leserecht an der Quelle) und Eingaben prüft der Dienst.
 */

function whenOf(form: FormData): ResurfaceWhen {
  const choice = field(form, "choice");
  // Schnellwahl-Werte prüft zod im Dienst; ohne Schnellwahl zählt das Textfeld.
  return choice ? ({ choice } as ResurfaceWhen) : { text: field(form, "wann") };
}

/** Setzen bzw. ändern (Detailseite): Schnellwahl oder freie Eingabe, Haken „auch als Mitteilung“. */
export async function setResurfaceAction(type: ResurfaceSourceType, id: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const v = await setResurface(await requireActor(), { type, id, when: whenOf(form), notify: field(form, "mitteilung") === "1" });
    return { message: v.due ? "Steht jetzt auf der Übersicht unter „Wieder da“." : `Wieder ab ${v.label}.` };
  });
  revalidatePath("/", "layout");
  return res;
}

/** „Später“ auf der Übersicht: nur ein neuer Tag, die Wahl der Mitteilung bleibt. */
export async function laterResurfaceAction(type: ResurfaceSourceType, id: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const v = await setResurface(await requireActor(), { type, id, when: whenOf(form) });
    return { message: `Wieder ab ${v.label}.` };
  });
  revalidatePath("/", "layout");
  return res;
}

/** Entfernen (Detailseite) bzw. „Gesehen“ (Übersicht) — beides löscht die eigene Wiedervorlage. */
export async function clearResurfaceAction(type: ResurfaceSourceType, id: string, seen: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await clearResurface(await requireActor(), type, id, { seen });
    return { message: seen ? "Weggelegt." : "Entfernt." };
  });
  revalidatePath("/", "layout");
  return res;
}
