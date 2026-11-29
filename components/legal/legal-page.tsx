import Link from "next/link";

import { LEGAL_VERSION, type LegalSection } from "@/lib/legal/text";

/** Öffentliche Textseite (Datenschutz, Nutzungsbedingungen) — ohne Anmeldung erreichbar. */
export function LegalPage({ title, sections, other }: { title: string; sections: LegalSection[]; other: { href: string; label: string } }) {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-10" data-testid="legal-page">
      <header className="flex flex-col gap-1">
        <p className="muted">Digital Brain</p>
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="text-xs text-muted">Stand: {LEGAL_VERSION}</p>
      </header>
      {sections.map((s) => (
        <section key={s.title} className="flex flex-col gap-2">
          <h2 className="font-semibold">{s.title}</h2>
          {s.paragraphs?.map((p) => (
            <p key={p} className="text-sm leading-relaxed [overflow-wrap:anywhere]">
              {p}
            </p>
          ))}
          {s.items && (
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm leading-relaxed">
              {s.items.map((i) => (
                <li key={i} className="[overflow-wrap:anywhere]">
                  {i}
                </li>
              ))}
            </ul>
          )}
          {s.after?.map((p) => (
            <p key={p} className="text-sm leading-relaxed [overflow-wrap:anywhere]">
              {p}
            </p>
          ))}
        </section>
      ))}
      <footer className="flex flex-wrap gap-4 border-t border-line pt-4 text-sm">
        <Link href={other.href} className="link">
          {other.label}
        </Link>
        <Link href="/login" className="link">
          Zur Anmeldung
        </Link>
      </footer>
    </main>
  );
}
