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
import { getBookmark } from "@/lib/bookmarks/service";
import { bookmarkHref, noteHref } from "@/lib/content/links";
import { getNote } from "@/lib/content/notes";
import { prisma } from "@/lib/prisma";
import { publicShareBadge } from "@/lib/shares/service";
import { publicBaseUrl } from "@/mcp/context";

import { createPublicShareAction } from "../../actions";

export const metadata: Metadata = { title: "Öffentlich teilen" };

/**
 * Öffentlichen Link für eine Notiz bzw. einen gespeicherten Link anlegen und
 * die vorhandenen verwalten (lib/shares, Regel 8 in lib/access). Leserecht
 * nötig (sonst 404), Anlegen nur mit Recht zum Teilen; ausgeschaltet → 404.
 */
export default async function SharePage({ params }: { params: Promise<{ art: string; id: string }> }) {
  const actor = await requirePageActor();
  const { art, id } = await params;
  const kind = art === "notiz" ? "NOTE" : art === "link" ? "BOOKMARK" : null;
  if (!kind) notFound();
  const item = kind === "NOTE" ? await orNotFound(getNote(actor, id)) : await orNotFound(getBookmark(actor, id));
  const badge = await orNotFound(publicShareBadge(actor, kind, item.id));
  if (!badge) notFound();
  const place = await prisma.project.findUniqueOrThrow({ where: { id: item.projectId }, select: { slug: true, topics: { where: { id: item.topicId ?? "" }, select: { slug: true } } } });
  const contentPlace = { projectSlug: place.slug, topicSlug: place.topics[0]?.slug ?? null };
  const backHref = kind === "NOTE" ? noteHref(contentPlace, item.id) : bookmarkHref(contentPlace, item.id);

  return (
    <div className={`${FORM_WIDTH} flex flex-col gap-5`}>
      <div className="flex flex-col gap-1">
        <Link href={backHref} className="link text-sm">
          ← {item.title}
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Öffentlich teilen</h1>
          <HelpLink to="oeffentlichTeilen" />
        </div>
        <p className="muted">
          {kind === "NOTE" ? "Notiz" : "Link"} „{item.title}“
        </p>
      </div>

      <div className="rounded-md border border-danger p-3 text-sm" role="note" data-testid="share-warning">
        <strong>Jeder mit dem Link kann den aktuellen Inhalt lesen</strong> — auch spätere Änderungen
        {kind === "NOTE" ? " und eingebundene Bilder und Anhänge vom selben Ort" : ""}, ohne Konto und ohne Anmeldung. Interne Verweise auf
        andere Inhalte erscheinen dort nur als Text. Verschieben, Löschen oder Widerrufen beenden den Link sofort.
      </div>

      {/* Gemeinsam für Formular und Liste: die neue Adresse steht nur einmal (oben). */}
      <CreatedShareProvider>
      <section className="card flex flex-col gap-3">
        <h2 className="font-semibold">Neuer Link</h2>
        {badge.canShare ? (
          <CreateShareForm action={createPublicShareAction.bind(null, kind, item.id)} baseUrl={publicBaseUrl()} title={item.title} />
        ) : (
          <p className="muted" data-testid="share-not-allowed">
            Hier kannst du nicht öffentlich teilen: Das darf, wer bearbeiten darf — in privaten Projekten nur der Eigentümer, in archivierten
            Projekten niemand.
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
