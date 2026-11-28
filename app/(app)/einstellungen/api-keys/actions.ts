"use server";

import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { createApiKey, revokeApiKey, transferAccessInput } from "@/lib/auth/api-keys";
import { requireActor } from "@/lib/auth/session";
import { ValidationError } from "@/lib/errors";

const EXPIRY_DAYS: Record<string, number | null> = { "30": 30, "90": 90, "365": 365, never: null };

export async function createApiKeyAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const actor = await requireActor();
    const expiry = field(form, "expires") || "90";
    if (!(expiry in EXPIRY_DAYS)) throw new ValidationError("Ungültige Laufzeit.");
    const days = EXPIRY_DAYS[expiry];
    const scopes: Array<{ projectId: string; access: "READ" | "WRITE" } | { topicId: string; access: "READ" | "WRITE" }> = [];
    for (const [name, value] of form.entries()) {
      if (typeof value !== "string" || (value !== "READ" && value !== "WRITE")) continue;
      const m = /^scope:(p|t):(.+)$/.exec(name);
      if (!m) continue;
      scopes.push(m[1] === "p" ? { projectId: m[2], access: value } : { topicId: m[2], access: value });
    }
    const transfer = transferAccessInput.safeParse(field(form, "transfer") || "NONE");
    if (!transfer.success) throw new ValidationError("Ungültiges Transfer-Recht.");
    const key = await createApiKey(actor, {
      name: field(form, "name"),
      expiresAt: days === null ? null : new Date(Date.now() + days * 86_400_000),
      scopes,
      transferAccess: transfer.data,
    });
    return { secret: key.secret, message: "Key angelegt." };
  });
  revalidatePath("/einstellungen/api-keys");
  return res;
}

export async function revokeApiKeyAction(keyId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await revokeApiKey(await requireActor(), keyId);
  });
  revalidatePath("/einstellungen/api-keys");
  return res;
}
