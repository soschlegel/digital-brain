import type { Metadata } from "next";
import Link from "next/link";

import { canAdministrate } from "@/lib/access";
import { requirePageActor } from "@/lib/auth/session";
import { listHelpTopics } from "@/lib/help/content";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Hilfe" };

/**
 * Anwender-Hilfe: Inhaltsverzeichnis. Die Texte stehen als Markdown in
 * docs/anwender/ (je Thema eine Datei, Reihenfolge nach der Nummer im
 * Dateinamen) und werden serverseitig gelesen — siehe lib/help/.
 */
export default async function HelpIndexPage() {
  const actor = await requirePageActor();
  const topics = listHelpTopics({ isAdmin: canAdministrate(actor) });

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Hilfe</h1>
        <p className="muted mt-1 max-w-3xl">
          Erklärungen für alle, die mit Digital Brain arbeiten — ohne Technik. Such dir ein Thema aus. An vielen Stellen der App führt dich außerdem ein
          kleines „?“ direkt zur passenden Erklärung.
        </p>
        <p className="mt-2 text-sm">
          <Link href="/neuigkeiten" className="link">
            Neuigkeiten: Was ist neu?
          </Link>
        </p>
      </div>
      <ol className="grid gap-3 sm:grid-cols-2" data-testid="help-topics">
        {topics.map((t) => (
          <li key={t.slug}>
            <Link href={`/hilfe/${t.slug}`} className="card block h-full hover:border-accent-500" data-testid="help-topic-link">
              <span className="block font-medium">
                {t.title}
                {t.adminOnly && <span className="ml-2 rounded bg-bg px-1.5 py-0.5 text-xs font-normal text-muted">nur für Admins</span>}
              </span>
              <span className="mt-1 block text-sm text-muted">{t.summary}</span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
