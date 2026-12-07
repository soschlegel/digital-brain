import type { Metadata } from "next";

import { ProfileSettings } from "@/components/settings/profile";
import { requirePageActor } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Profil" };

export default async function ProfilePage() {
  const actor = await requirePageActor();
  return <ProfileSettings actor={actor} />;
}
