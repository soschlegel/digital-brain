import Link from "next/link";
import { notFound } from "next/navigation";

import { HelpBody } from "@/components/help/help-body";
import { FORM_WIDTH } from "@/components/ui/page-width";
import { canAdministrate } from "@/lib/access";
import { requirePageActor } from "@/lib/auth/session";
import { getHelpTopic, listHelpTopics } from "@/lib/help/content";

export const dynamic = "force-dynamic";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function generateMetadata({ params }: { params: Promise<{ thema: string }> }) {
  const actor = await requirePageActor();
  const { thema } = await params;
  const found = SLUG.test(thema) ? getHelpTopic(thema, { isAdmin: canAdministrate(actor) }) : null;
  return { title: found ? `${found.topic.title} · Hilfe` : "Hilfe" };
}

/** Ein Thema der Anwender-Hilfe (docs/anwender/NN-thema.md). */
export default async function HelpTopicPage({ params }: { params: Promise<{ thema: string }> }) {
  const actor = await requirePageActor();
  const isAdmin = canAdministrate(actor);
  const { thema } = await params;
  const found = SLUG.test(thema) ? getHelpTopic(thema, { isAdmin }) : null;
  if (!found) notFound();
  const { topic, doc } = found;
  const topics = listHelpTopics({ isAdmin });
  const index = topics.findIndex((t) => t.slug === topic.slug);
  const prev = index > 0 ? topics[index - 1] : null;
  const next = index >= 0 && index < topics.length - 1 ? topics[index + 1] : null;
  const sections = doc.parts.flatMap((p) => (p.type === "heading" && p.level === 2 ? [p] : []));

  return (
    <article className={`${FORM_WIDTH} flex flex-col gap-4`} aria-labelledby="help-title">
      <p className="text-sm">
        <Link href="/hilfe" className="link">
          ← Alle Hilfethemen
        </Link>
      </p>
      <h1 id="help-title" className="text-2xl font-semibold">
        {doc.title}
      </h1>
      {sections.length > 1 && (
        <nav aria-label="Auf dieser Seite" className="card text-sm" data-testid="help-toc">
          <p className="mb-1 font-medium">Auf dieser Seite</p>
          <ul className="flex flex-col gap-1">
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="link">
                  {s.text}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <HelpBody doc={doc} />
      {(prev || next) && (
        <nav aria-label="Weitere Hilfethemen" className="flex flex-wrap justify-between gap-3 border-t border-line pt-4 text-sm">
          {prev ? (
            <Link href={`/hilfe/${prev.slug}`} className="btn max-w-full whitespace-normal" rel="prev">
              ← {prev.title}
            </Link>
          ) : (
            <span />
          )}
          {next && (
            <Link href={`/hilfe/${next.slug}`} className="btn max-w-full whitespace-normal" rel="next">
              {next.title} →
            </Link>
          )}
        </nav>
      )}
    </article>
  );
}
