"use server";

import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { checkMailAccount, removeMailAccount, saveMailAccount, setMailFolders } from "@/lib/mail/account";

function folderCount(n: number): string {
  return n === 1 ? "1 Ordner" : `${n} Ordner`;
}

/** „Prüfen und speichern“ (Server, Port, Benutzer, Passwort). Nie das Passwort zurück. */
export async function saveMailAccountAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await saveMailAccount(await requireActor(), {
      host: field(form, "host"),
      port: field(form, "port") || undefined,
      username: field(form, "username"),
      password: field(form, "password"),
    });
    const chosen = r.account.folders.length;
    return {
      message: `Anmeldung geklappt, gespeichert. Im Postfach gibt es ${folderCount(r.check.folders.length)}${chosen ? `; gewählt: ${folderCount(chosen)}` : " — wähle unten, welche die App zeigt"}.`,
    };
  });
  revalidatePath("/", "layout");
  return res;
}

/** Ordner wählen: Häkchen `folder` (Pfad) und `subfolders` (Pfad) je Ordner. */
export async function saveMailFoldersAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const chosen = form.getAll("folder").filter((v): v is string => typeof v === "string");
    const sub = new Set(form.getAll("subfolders").filter((v): v is string => typeof v === "string"));
    const saved = await setMailFolders(
      await requireActor(),
      chosen.map((path) => ({ path, subfolders: sub.has(path) })),
    );
    return { message: saved.length ? `Gespeichert: ${folderCount(saved.length)}.` : "Gespeichert — kein Ordner gewählt." };
  });
  revalidatePath("/", "layout");
  return res;
}

export async function checkMailAccountAction(_s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await checkMailAccount(await requireActor());
    return { message: `Verbindung in Ordnung (${folderCount(r.folders.length)} im Postfach).` };
  });
  revalidatePath("/einstellungen/posteingang");
  return res;
}

export async function removeMailAccountAction(_s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await removeMailAccount(await requireActor());
    return { message: "Verbindung entfernt — Zugangsdaten und Zwischenspeicher sind gelöscht." };
  });
  revalidatePath("/", "layout");
  return res;
}
