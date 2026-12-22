import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import type { Actor } from "@/lib/access";
import type { ContentReference } from "@/lib/content/reference-parse";
import { listReferencingNotes } from "@/lib/content/references";

import { CopyReferenceButton } from "./copy-reference";

/**
 * „Verwendet in“: Notizen, die auf diesen Inhalt verweisen — nur solche, die
 * der Betrachter lesen darf (lib/content/references.ts → lib/access). Das
 * Recht am Inhalt selbst hat die Detailseite schon geprüft. Mit `copy`
 * zusätzlich „Verweis kopieren“ (kopiert den fertigen Markdown-Verweis).
 */
export async function UsedIn({ actor, target, copy }: { actor: Actor; target: ContentReference; copy?: { markdown: string } }) {
  const notes = await listReferencingNotes(actor, target);
  return (
    <section className="flex flex-col gap-2" data-testid="used-in" aria-labelledby={`used-in-${target.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`used-in-${target.id}`} className="flex items-center gap-2 font-semibold">
          Verwendet in
          <HelpLink to="verwendetIn" />
        </h3>
        {copy && <CopyReferenceButton markdown={copy.markdown} />}
      </div>
      {notes.length === 0 ? (
        <p className="muted" data-testid="used-in-empty">
          Noch keine Notiz verweist hierher.{copy ? " Mit „Verweis kopieren“ holst du einen Verweis, den du in eine Notiz einfügen kannst." : ""}
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface text-sm">
          {notes.map((n) => (
            <li key={n.id} className="flex flex-wrap items-baseline gap-x-2 px-3 py-2">
              <span aria-hidden>📝</span>
              <Link href={n.href} className="link font-medium" data-testid="used-in-note">
                {n.title}
              </Link>
              <span className="text-xs text-muted">{n.place}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}