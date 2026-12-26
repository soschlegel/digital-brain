import Link from "next/link";

/**
 * Umschalter der Aufgabenfilter aus Links (teilbar, ohne JavaScript
 * bedienbar) — Sammelseite und Reiter „Aufgaben“.
 */
export function Segmented({ label, options, testId }: { label: string; options: Array<{ label: string; href: string; current: boolean }>; testId: string }) {
  return (
    <nav aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-lg border border-line bg-surface p-0.5" data-testid={testId}>
      {options.map((o) => (
        <Link
          key={o.href + o.label}
          href={o.href}
          aria-current={o.current ? "page" : undefined}
          className="inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-3 text-sm text-muted hover:text-ink aria-[current=page]:bg-surface-2 aria-[current=page]:font-medium aria-[current=page]:text-ink sm:min-h-8"
        >
          {o.label}
        </Link>
      ))}
    </nav>
  );
}
