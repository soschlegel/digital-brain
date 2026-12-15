"use server";

import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { createPublicShare, revokePublicShare, type PublicShareKind } from "@/lib/shares/service";

/**
 * Server Actions der öffentlichen Teilen-Links (lib/shares). Rechte prüfen
 * die Dienste über lib/access (Regel 8). Nach dem Anlegen geht der Pfad
 * /s/<token> als `secret` an das Formular; später liefert ihn nur noch die
 * Liste dem Ersteller (`ShareListItem.address`).
 */
export async function createPublicShareAction(kind: PublicShareKind, targetId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const created = await createPublicShare(await requireActor(), {
      kind,
      targetId,
      validity: field(form, "validity") as "1" | "7" | "30" | "date" | "never",
      date: field(form, "date") || undefined,
      password: field(form, "password") || undefined,
    });
    revalidatePath("/", "layout");
    return {
      secret: created.path,
      message: created.hasPassword ? "Link angelegt (mit Passwort)." : "Link angelegt.",
    };
  });
}

/** Widerrufen — sofort wirksam. */
export async function revokePublicShareAction(shareId: string, _s: ActionState): Promise<ActionState> {
  return runAction(async () => {
    await revokePublicShare(await requireActor(), shareId);
    revalidatePath("/", "layout");
    return { message: "Link widerrufen." };
  });
}
