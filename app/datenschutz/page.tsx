import type { Metadata } from "next";

import { LegalPage } from "@/components/legal/legal-page";
import { loadLegalContext } from "@/lib/legal/context";
import { privacySections } from "@/lib/legal/text";

export const metadata: Metadata = { title: "Datenschutzerklärung" };
// Hängt von Einstellungen der Verwaltung ab — nie zur Bauzeit festschreiben.
export const dynamic = "force-dynamic";

export default async function PrivacyPage() {
  return <LegalPage title="Datenschutzerklärung" sections={privacySections(await loadLegalContext())} other={{ href: "/nutzungsbedingungen", label: "Nutzungsbedingungen" }} />;
}
