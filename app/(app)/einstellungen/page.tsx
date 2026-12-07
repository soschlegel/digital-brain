import type { Metadata } from "next";

import { ProfileSettings } from "@/components/settings/profile";
import { requirePageActor } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Einstellungen" };

/**
 * Startseite der Einstellungen: am Handy nur die gruppierte Liste (der
 * Rahmen blendet den Inhalt dort aus), ab Tablet-Breite daneben das Profil.
 */
export default async function SettingsPage() {
  const actor = await requirePageActor();
  return <ProfileSettings actor={actor} />;
}
