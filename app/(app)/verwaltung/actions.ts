"use server";

import type { UserRole } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { resetUserMfa, setMfaRequired } from "@/lib/auth/mfa";
import { requireAdmin } from "@/lib/auth/session";
import { setGoogleCalendarEnabled } from "@/lib/calendar/google/config";
import { setConnectorUrl } from "@/lib/settings/connector";
import { setOperator } from "@/lib/settings/operator";
import { inviteUser, setUserBlocked, setUserRole } from "@/lib/users/service";

/** Google Kalender (direktes Eintragen) für die Instanz ein- bzw. ausschalten. */
export async function setCalendarEnabledAction(enabled: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setGoogleCalendarEnabled(await requireAdmin(), enabled);
    return { message: enabled ? "Direktes Eintragen in Google Kalender ist eingeschaltet." : "Direktes Eintragen ist ausgeschaltet." };
  });
  revalidatePath("/", "layout");
  return res;
}

export async function setMfaRequiredAction(required: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setMfaRequired(await requireAdmin(), required);
    return { message: required ? "MFA ist jetzt für alle Pflicht." : "MFA ist wieder freiwillig." };
  });
  revalidatePath("/verwaltung");
  return res;
}

export async function resetUserMfaAction(userId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await resetUserMfa(await requireAdmin(), userId);
    return { message: "MFA zurückgesetzt." };
  });
  revalidatePath("/verwaltung");
  return res;
}

export async function inviteUserAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const user = await inviteUser(await requireAdmin(), {
      email: field(form, "email"),
      name: field(form, "name") || undefined,
      role: (field(form, "role") || "USER") as UserRole,
    });
    return { message: `${user.email} eingeladen.` };
  });
  revalidatePath("/verwaltung");
  return res;
}

export async function setUserRoleAction(userId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await setUserRole(await requireAdmin(), userId, field(form, "role") as UserRole);
  });
  revalidatePath("/verwaltung");
  return res;
}

export async function setUserBlockedAction(userId: string, blocked: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setUserBlocked(await requireAdmin(), userId, blocked);
  });
  revalidatePath("/verwaltung");
  return res;
}

/** Betreiberangaben für die öffentlichen Seiten Datenschutz und Nutzungsbedingungen. */
export async function setOperatorAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await setOperator(await requireAdmin(), { name: field(form, "operatorName"), email: field(form, "operatorEmail"), address: field(form, "operatorAddress") });
    return { message: "Angaben gespeichert." };
  });
  revalidatePath("/verwaltung");
  return res;
}

export async function setConnectorUrlAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const value = await setConnectorUrl(await requireAdmin(), field(form, "connectorUrl"));
    return { message: value ? "Adresse gespeichert." : "Adresse entfernt — es gilt wieder MCP_CONNECTOR_URL." };
  });
  revalidatePath("/verwaltung");
  revalidatePath("/einstellungen/api-keys");
  return res;
}
