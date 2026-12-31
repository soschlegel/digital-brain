"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { field, runAction, type ActionState } from "@/lib/action";
import { apiKeyScopeInput, createApiKey, deleteApiKey, deleteInactiveApiKeys, revokeApiKey, transferAccessInput, updateApiKey } from "@/lib/auth/api-keys";
import { requireActor } from "@/lib/auth/session";
import { ValidationError } from "@/lib/errors";

const EXPIRY_DAYS: Record<string, number | null> = { "30": 30, "90": 90, "365": 365, never: null };

/** Ablauf aus der Auswahl; `keep` (nur beim Bearbeiten) = unverändert → undefined. */
function expiryFromForm(form: FormData, fallback: string, allowKeep: boolean): Date | null | undefined {
  const expiry = field(form, "expires") || fallback;
  if (allowKeep && expiry === "keep") return undefined;
  if (!(expiry in EXPIRY_DAYS)) throw new ValidationError("Ungültige Laufzeit.");
  const days = EXPIRY_DAYS[expiry];
  return days === null ? null : new Date(Date.now() + days * 86_400_000);
}

/** Felder `scope:p:<id>` / `scope:t:<id>` der gemeinsamen Auswahl (scope-picker.tsx); leer = kein Zugriff. */
function scopesFromForm(form: FormData): Array<z.infer<typeof apiKeyScopeInput>> {
  const scopes: Array<z.infer<typeof apiKeyScopeInput>> = [];
  for (const [name, value] of form.entries()) {
    if (typeof value !== "string" || (value !== "READ" && value !== "WRITE")) continue;
    const m = /^scope:(p|t):(.+)$/.exec(name);
    if (!m) continue;
    scopes.push(m[1] === "p" ? { projectId: m[2], access: value } : { topicId: m[2], access: value });
  }
  return z.array(apiKeyScopeInput).max(200).parse(scopes);
}

function transferFromForm(form: FormData) {
  const transfer = transferAccessInput.safeParse(field(form, "transfer") || "NONE");
  if (!transfer.success) throw new ValidationError("Ungültiges Transfer-Recht.");
  return transfer.data;
}

/** Checkbox `topicCreate`: fehlt im Formular = aus. */
function topicCreateFromForm(form: FormData): boolean {
  return field(form, "topicCreate") === "on";
}

/** Checkbox `repoWrite`: fehlt im Formular = aus. */
function repoWriteFromForm(form: FormData): boolean {
  return field(form, "repoWrite") === "on";
}

/** Checkbox `fileFromUrl`: fehlt im Formular = aus. */
function fileFromUrlFromForm(form: FormData): boolean {
  return field(form, "fileFromUrl") === "on";
}

export async function createApiKeyAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const actor = await requireActor();
    const key = await createApiKey(actor, {
      name: field(form, "name"),
      expiresAt: expiryFromForm(form, "90", false) ?? null,
      scopes: scopesFromForm(form),
      transferAccess: transferFromForm(form),
      topicCreate: topicCreateFromForm(form),
      repoWrite: repoWriteFromForm(form),
      fileFromUrl: fileFromUrlFromForm(form),
    });
    return { secret: key.secret, message: "Key angelegt." };
  });
  revalidatePath("/einstellungen/api-keys");
  return res;
}

/**
 * Speichert Name, Laufzeit, Zugriffe und Transfer-Recht. Das Formular
 * schickt die Zugriffe immer vollständig — sie ersetzen die bisherigen.
 * Rechte prüft der Dienst; nach Erfolg zurück zur Liste.
 */
export async function updateApiKeyAction(keyId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const actor = await requireActor();
    await updateApiKey(actor, z.string().min(1).parse(keyId), {
      name: field(form, "name"),
      expiresAt: expiryFromForm(form, "keep", true),
      scopes: scopesFromForm(form),
      transferAccess: transferFromForm(form),
      topicCreate: topicCreateFromForm(form),
      repoWrite: repoWriteFromForm(form),
      fileFromUrl: fileFromUrlFromForm(form),
    });
  });
  revalidatePath("/einstellungen/api-keys");
  if (!res.ok) return res;
  redirect(`/einstellungen/api-keys?gespeichert=${encodeURIComponent(keyId)}`);
}

export async function revokeApiKeyAction(keyId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await revokeApiKey(await requireActor(), keyId);
  });
  revalidatePath("/einstellungen/api-keys");
  return res;
}

/** Löscht einen inaktiven Key endgültig; ob er inaktiv ist, entscheidet der Dienst. */
export async function deleteApiKeyAction(keyId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await deleteApiKey(await requireActor(), z.string().min(1).parse(keyId));
  });
  revalidatePath("/einstellungen/api-keys");
  return res;
}

/** Löscht genau die angezeigten Keys, soweit sie noch inaktiv sind — nicht mehr, als bestätigt wurde. */
export async function deleteInactiveApiKeysAction(keyIds: string[], _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await deleteInactiveApiKeys(await requireActor(), z.array(z.string().min(1)).min(1).parse(keyIds));
  });
  revalidatePath("/einstellungen/api-keys");
  return res;
}
