"use server";

import type { UserRole } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireAdmin } from "@/lib/auth/session";
import { inviteUser, setUserBlocked, setUserRole } from "@/lib/users/service";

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
