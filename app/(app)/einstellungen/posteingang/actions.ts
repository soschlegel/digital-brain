"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { errorMessage, field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { checkMailAccount, removeMailAccount, saveMailAccount, setMailFolders } from "@/lib/mail/account";

function folderCount(n: number): string {
  return n === 1 ? "1 Ordner" : `${n} Ordner`;
}

/**
 * „Prüfen und speichern“ (Bezeichnung, Server, Port, Benutzer, Passwort) für
 * ein neues (ohne `id`) oder vorhandenes Postfach. Nie das Passwort zurück.
 * Ein neues Postfach führt danach zu seiner Ordnerwahl.
 */
export async function saveMailAccountAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const id = field(form, "id") || undefined;
  let created: string | null = null;
  let res: ActionState;
  try {
    const r = await saveMailAccount(await requireActor(), {
      id,
      label: field(form, "label"),
      host: field(form, "host"),
      port: field(form, "port") || undefined,
      username: field(form, "username"),
      password: field(form, "password"),
    });
    if (!id) created = r.account.id;
    const chosen = r.account.folders.length;
    res = {
      ok: true,
      seq: Date.now(),
      message: `Anmeldung geklappt, gespeichert. Im Postfach gibt es ${folderCount(r.check.folders.length)}${chosen ? `; gewählt: ${folderCount(chosen)}` : " — wähle unten, welche die App zeigt"}.`,
    };
  } catch (err) {
    const msg = errorMessage(err);
    if (msg === null) throw err;
    return { ok: false, seq: Date.now(), error: msg };
  }
  revalidatePath("/", "layout");
  if (created) redirect(`/einstellungen/posteingang?postfach=${created}&neu=1`);
  return res;
}

/** Ordner eines Postfachs wählen: Häkchen `folder` (Pfad) und `subfolders` (Pfad) je Ordner. */
export async function saveMailFoldersAction(id: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const chosen = form.getAll("folder").filter((v): v is string => typeof v === "string");
    const sub = new Set(form.getAll("subfolders").filter((v): v is string => typeof v === "string"));
    const saved = await setMailFolders(
      await requireActor(),
      id,
      chosen.map((path) => ({ path, subfolders: sub.has(path) })),
    );
    return { message: saved.length ? `Gespeichert: ${folderCount(saved.length)}.` : "Gespeichert — kein Ordner gewählt." };
  });
  revalidatePath("/", "layout");
  return res;
}

export async function checkMailAccountAction(id: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await checkMailAccount(await requireActor(), id);
    return { message: `Verbindung in Ordnung (${folderCount(r.folders.length)} im Postfach).` };
  });
  revalidatePath("/einstellungen/posteingang");
  return res;
}

export async function removeMailAccountAction(id: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await removeMailAccount(await requireActor(), id);
    return { message: "Postfach entfernt — seine Zugangsdaten und sein Zwischenspeicher sind gelöscht." };
  });
  revalidatePath("/", "layout");
  if (res.ok) redirect("/einstellungen/posteingang");
  return res;
}
