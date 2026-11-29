import { Markdown, type UrlResolver } from "@/components/content/markdown";
import { helpImageSrc, rewriteHelpLinks, type HelpDoc } from "@/lib/help/markdown";

/** Links wie gewohnt (Standardbehandlung), Bilder nur aus public/hilfe-bilder/. */
const resolveHelpUrl: UrlResolver = (url, kind) => (kind === "image" ? helpImageSrc(url) : url);

const HEADING_CLASS = {
  2: "mb-2 mt-8 scroll-mt-4 text-xl font-semibold",
  3: "mb-2 mt-6 scroll-mt-4 text-lg font-semibold",
  4: "mb-2 mt-4 scroll-mt-4 font-semibold",
} as const;

/**
 * Hilfetext darstellen: Überschriften mit stabilem Anker (`id`), alles
 * dazwischen über die abgesicherte Markdown-Komponente (kein rohes HTML).
 */
export function HelpBody({ doc }: { doc: HelpDoc }) {
  return (
    <div className="max-w-3xl" data-testid="help-body">
      {doc.parts.map((part, i) => {
        if (part.type === "markdown")
          return (
            <Markdown key={i} resolveUrl={resolveHelpUrl}>
              {rewriteHelpLinks(part.text)}
            </Markdown>
          );
        const Tag = `h${part.level}` as "h2" | "h3" | "h4";
        return (
          <Tag key={part.id} id={part.id} className={`group ${HEADING_CLASS[part.level]}`}>
            {part.text}
            <a
              href={`#${part.id}`}
              className="ml-2 text-sm font-normal text-muted opacity-0 hover:text-accent-600 focus:opacity-100 group-hover:opacity-100 max-md:opacity-60"
              aria-label={`Link zu „${part.text}“`}
            >
              #
            </a>
          </Tag>
        );
      })}
    </div>
  );
}
