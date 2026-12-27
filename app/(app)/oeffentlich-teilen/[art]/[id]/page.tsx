import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { HelpLink } from "@/components/HelpLink";
import { orNotFound } from "@/components/content/not-found";
import { CreateShareForm } from "@/components/shares/create-share-form";
import { CreatedShareProvider } from "@/components/shares/created-share";
import { ShareList } from "@/components/shares/share-list";
import { FORM_WIDTH } from "@/components/ui/page-width";
import { requirePageActor } from "@/lib/auth/session";
import { SHARE_LABEL, shareKindOfSegment } from "@/lib/shares/kinds";
import { publicShareBadge, publicShareTarget } from "@/lib/shares/service";
import { publicBaseUrl } from "@/mcp/context";

import { createPublicShareAction } from "../../actions";

export const metadata: Metadata = { title: "Öffentlich teilen" };

/**
 * Öffentlichen Link für einen Inhalt oder ein ganzes Topic anlegen und die
 * vorhandenen verwalten (lib/shares, Regel 8 in lib/access). Leserecht
 * nötig (sonst 404), Anlegen nur mit Recht zum Teilen; ausgeschaltet → 404.
 */
export default async function SharePage({ params }: { params: Promise<{ art: string; id: string }> }) {
  const actor = await requirePageActor();
  const { art, id } = await params;
  const kind = shareKindOfSegment(art);
  if (!kind) notFound();
  const badge = await orNotFound(publicShareBadge(actor, kind, id));
  if (!badge) notFound();
  // Erst nach der Rechteprüfung oben: Titel und Adresse des Ziels.
  const item = await orNotFound(publicShareTarget(actor, kind, id));

  return (
    <div className={`${FORM_WIDTH} flex flex-col gap-5`}>
      <div className="flex flex-col gap-1">
        <Link href={item.href} className="link text-sm">
          ← {item.title}
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Öffentlich teilen</h1>
          <HelpLink to="oeffentlichTeilen" />
        </div>
        <p className="muted">
          {SHARE_LABEL[kind]} „{item.title}“
        </p>
      </div>

      <div className="rounded-md border border-danger p-3 text-sm" role="note" data-testid="share-warning">
        {kind === "TOPIC" ? (
          <>
            <strong>Jeder mit dem Link kann alles lesen, was in diesem Topic liegt</strong> — Beschreibung, Notizen, Links, Dateien und Grafiken, ohne
            Konto und ohne Anmeldung. <strong>Das gilt auch für alles, was du oder andere später hier ablegen</strong> — es ist sofort
            öffentlich. Sag den anderen Bescheid, die hier mitarbeiten. Nicht gezeigt werden archivierte Einträge, Repos und
            alles außerhalb des Topics. Löschen oder Widerrufen beenden den Link sofort.
          </>
        ) : (
          <>
            <strong>Jeder mit dem Link kann den aktuellen Inhalt lesen</strong> — auch spätere Änderungen
            {kind === "NOTE" ? " und eingebundene Bilder und Anhänge vom selben Ort" : kind === "FILE" ? " und neue Versionen, nicht aber ältere" : ""}, ohne Konto und
            ohne Anmeldung. Interne Verweise auf andere Inhalte erscheinen dort nur als Text. Verschieben, Löschen oder Widerrufen beenden den Link
            sofort.
          </>
        )}
      </div>

      {/* Gemeinsam für Formular und Liste: die neue Adresse steht nur einmal (oben). */}
      <CreatedShareProvider>
      <section className="card flex flex-col gap-3">
        <h2 className="font-semibold">Neuer Link</h2>
        {badge.canShare ? (
          <CreateShareForm action={createPublicShareAction.bind(null, kind, id)} baseUrl={publicBaseUrl()} title={item.title} />
        ) : (
          <p className="muted" data-testid="share-not-allowed">
            Hier kannst du nicht öffentlich teilen: Das darf, wer bearbeiten darf — in privaten Projekten
            nur der Eigentümer, im Archiv niemand.
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Aktive Links</h2>
        <ShareList items={badge.manageable} empty={badge.count > 0 ? "Es gibt aktive Links, die nur ihre Ersteller oder Verwalter sehen." : "Noch keine aktiven Links."} />
      </section>
      </CreatedShareProvider>
    </div>
  );
}
