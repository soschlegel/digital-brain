"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { setProjectPin } from "@/lib/navigation/service";
import { setNavItem, setProjectOrder, setSimilarShown, setStartView, setTheme } from "@/lib/preferences/service";
import { THEME_COOKIE } from "@/lib/preferences/theme";

/**
 * Persönliche Einstellungen der Oberfläche (Darstellung, Navigation). Reine
 * Formular-Actions: funktionieren auch ohne JavaScript. Ungültige Eingaben
 * prüft der Dienst (zod) — dann bleibt alles, wie es war, und Schalter
 * (`SettingSwitch`) wie Auswahl (`ChoiceForm`) bekommen die Meldung dazu.
 */

const ONE_YEAR = 60 * 60 * 24 * 365;

/** Farbschema speichern und als Cookie setzen (das Wurzel-Layout liest es für `data-theme`). */
export async function setThemeAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const theme = await setTheme(await requireActor(), form.get("theme"));
    (await cookies()).set(THEME_COOKIE, theme, { path: "/", maxAge: ONE_YEAR, sameSite: "lax", httpOnly: false });
  });
  revalidatePath("/", "layout");
  return res;
}

/** Punkt der Navigation ein- bzw. ausschalten (Seitenleiste und untere Leiste). */
export async function toggleNavAction(key: string, on: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setNavItem(await requireActor(), key, on);
    return { message: on ? "Eingeblendet." : "Ausgeblendet." };
  });
  revalidatePath("/", "layout");
  return res;
}

/** Reihenfolge der Projekte in der Seitenleiste. */
export async function setProjectOrderAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await setProjectOrder(await requireActor(), form.get("order"));
  });
  revalidatePath("/", "layout");
  return res;
}

/** Startansicht: volle Übersicht oder ruhig (wirkt auf „/“ und die Zähler der Navigation). */
export async function setStartViewAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await setStartView(await requireActor(), form.get("startView"));
  });
  revalidatePath("/", "layout");
  return res;
}

/** „Ähnliches anzeigen“ auf Detailseiten und in der Schnelleingabe. */
export async function setSimilarShownAction(on: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setSimilarShown(await requireActor(), on);
  });
  revalidatePath("/", "layout");
  return res;
}

/** Angeheftetes Projekt lösen (Liste unter Einstellungen → Navigation). */
export async function unpinAction(form: FormData): Promise<void> {
  const projectId = z.string().min(1).max(64).safeParse(form.get("projectId"));
  if (!projectId.success) return;
  await setProjectPin(await requireActor(), projectId.data, false).catch(() => null);
  revalidatePath("/", "layout");
}
