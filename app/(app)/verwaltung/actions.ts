"use server";

import type { UserRole } from "@/lib/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { field, runAction, type ActionState } from "@/lib/action";
import { resetUserMfa, setMfaRequired } from "@/lib/auth/mfa";
import { requireAdmin } from "@/lib/auth/session";
import { setGoogleCalendarEnabled } from "@/lib/calendar/google/config";
import { deletePrivateProjectAsAdmin } from "@/lib/projects/service";
import { setConnectorUrl } from "@/lib/settings/connector";
import { setOperator } from "@/lib/settings/operator";
import { resetUserTopicOverrides, setUserProjectRole, setUserTopicRole } from "@/lib/users/assignments";
import { deleteUser, inviteUser, setUserBlocked, setUserRole } from "@/lib/users/service";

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
  revalidatePath("/verwaltung", "layout");
  return res;
}

export async function resetUserMfaAction(userId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await resetUserMfa(await requireAdmin(), userId);
    return { message: "MFA zurückgesetzt." };
  });
  revalidatePath("/verwaltung", "layout");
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
  revalidatePath("/verwaltung", "layout");
  return res;
}

export async function setUserRoleAction(userId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await setUserRole(await requireAdmin(), userId, field(form, "role") as UserRole);
  });
  revalidatePath("/verwaltung", "layout");
  return res;
}

export async function setUserBlockedAction(userId: string, blocked: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setUserBlocked(await requireAdmin(), userId, blocked);
  });
  revalidatePath("/verwaltung", "layout");
  return res;
}

/**
 * Nutzer ohne Spuren löschen. Von der Detailseite (`backToList`) geht es
 * danach zur Liste zurück — die Seite des Gelöschten gibt es nicht mehr.
 */
export async function deleteUserAction(userId: string, backToList: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await deleteUser(await requireAdmin(), userId);
    return { message: "Nutzer gelöscht." };
  });
  revalidatePath("/verwaltung", "layout");
  if (res.ok && backToList) redirect("/verwaltung/benutzer?geloescht=1");
  return res;
}

// --- Zuordnungen auf der Detailseite eines Nutzers ---------------------------

function revalidateAssignments() {
  revalidatePath("/verwaltung", "layout");
  // Mitgliederlisten und Sichtbarkeit in den Projekten ändern sich mit.
  revalidatePath("/projekte", "layout");
}

/** Projekt-Rolle eines Nutzers setzen; „NONE“ entfernt die Mitgliedschaft. */
export async function setUserProjectRoleAction(userId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await setUserProjectRole(await requireAdmin(), userId, field(form, "projectId"), field(form, "role"));
    return { message: "Gespeichert." };
  });
  revalidateAssignments();
  return res;
}

/** Topic-Rolle eines Nutzers setzen; „INHERIT“ entfernt sie (dann gilt die Projekt-Rolle). */
export async function setUserTopicRoleAction(userId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await setUserTopicRole(await requireAdmin(), userId, field(form, "topicId"), field(form, "role"));
    return { message: "Gespeichert." };
  });
  revalidateAssignments();
  return res;
}

/** Alle Topic-Abweichungen des Nutzers in einem Projekt entfernen. */
export async function resetUserTopicOverridesAction(userId: string, projectId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const n = await resetUserTopicOverrides(await requireAdmin(), userId, projectId);
    return { message: n === 1 ? "1 Abweichung entfernt." : `${n} Abweichungen entfernt.` };
  });
  revalidateAssignments();
  return res;
}

/** Betreiberangaben für die öffentlichen Seiten Datenschutz und Nutzungsbedingungen. */
export async function setOperatorAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await setOperator(await requireAdmin(), { name: field(form, "operatorName"), email: field(form, "operatorEmail"), address: field(form, "operatorAddress") });
    return { message: "Angaben gespeichert." };
  });
  revalidatePath("/verwaltung", "layout");
  return res;
}

export async function setConnectorUrlAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const value = await setConnectorUrl(await requireAdmin(), field(form, "connectorUrl"));
    return { message: value ? "Adresse gespeichert." : "Adresse entfernt — es gilt wieder MCP_CONNECTOR_URL." };
  });
  revalidatePath("/verwaltung", "layout");
  revalidatePath("/einstellungen/api-keys");
  return res;
}

// --- Private Projekte ---------------------------------------------------------

/** Privates Projekt ohne Einblick löschen; der Dienst verlangt den exakt eingetippten Namen. */
export async function deletePrivateProjectAction(projectId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await deletePrivateProjectAsAdmin(await requireAdmin(), projectId, { confirmName: field(form, "confirmName") });
    return { message: "Projekt gelöscht." };
  });
  revalidatePath("/verwaltung", "layout");
  revalidatePath("/projekte", "layout");
  return res;
}
