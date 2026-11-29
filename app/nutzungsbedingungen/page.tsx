import type { Metadata } from "next";

import { LegalPage } from "@/components/legal/legal-page";
import { loadLegalContext } from "@/lib/legal/context";
import { termsSections } from "@/lib/legal/text";

export const metadata: Metadata = { title: "Nutzungsbedingungen" };
export const dynamic = "force-dynamic";

export default async function TermsPage() {
  return <LegalPage title="Nutzungsbedingungen" sections={termsSections(await loadLegalContext())} other={{ href: "/datenschutz", label: "Datenschutzerklärung" }} />;
}
