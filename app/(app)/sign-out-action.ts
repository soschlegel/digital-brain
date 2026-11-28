"use server";

import { signOut } from "@/lib/auth/auth";

/** Abmelden (Kopfzeile und Menü „Mehr“ der unteren Leiste). */
export async function signOutAction(): Promise<void> {
  await signOut({ redirectTo: "/login" });
}
