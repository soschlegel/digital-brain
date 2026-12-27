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
 * prüft der Dienst (zod) — dann bleibt alles, wie es war. Die Schalter
 * (`SettingSwitch`) bekommen zusätzlich eine Rückmeldung.
 */

const ONE_YEAR = 60 * 60 * 24 * 365;

/** Farbschema speichern und als Cookie setzen (das Wurzel-Layout liest es für `data-theme`). */
export async function setThemeAction(form: FormData): Promise<void> {
  const actor = await requireActor();
  const theme = await setTheme(actor, form.get("theme")).catch(() => null);
  if (!theme) return;
  (await cookies()).set(THEME_COOKIE, theme, { path: "/", maxAge: ONE_YEAR, sameSite: "lax", httpOnly: false });
  revalidatePath("/", "layout");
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
export async function setProjectOrderAction(form: FormData): Promise<void> {
  const actor = await requireActor();
  await setProjectOrder(actor, form.get("order")).catch(() => null);
  revalidatePath("/", "layout");
}

/** Startansicht: volle Übersicht oder ruhig (wirkt auf „/“ und die Zähler der Navigation). */
export async function setStartViewAction(form: FormData): Promise<void> {
  const actor = await requireActor();
  await setStartView(actor, form.get("startView")).catch(() => null);
  revalidatePath("/", "layout");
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
