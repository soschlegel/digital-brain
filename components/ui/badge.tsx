import type { ComponentProps, ReactNode } from "react";

/**
 * Etikett (Pille) — EIN Baustein für jeden Zustand, jede Herkunft und jedes
 * Stichwort (docs/komponenten/oberflaeche.md#etiketten). Der Ton trägt die
 * Bedeutung nie allein: Der Text sagt immer, worum es geht. Alle Farbpaare
 * erreichen hell und dunkel mindestens 4,5:1 (tests/misc/project-colors.test.ts).
 */
const TONE = {
  /** Zustand, der den Umgang einschränkt oder erklärt: Archiviert, Checkliste, Rolle. */
  neutral: "bg-surface-2 text-muted ring-line",
  /** Beiläufige Angabe zu Herkunft oder Art: Ausgeblendet, ohne KI, Spiegel. */
  outline: "text-muted ring-line",
  /** Fällt auf, ohne zu warnen: neu, aktuell, Privat, öffentlich geteilt, Stichwort. */
  accent: "bg-accent-50 text-accent-700 ring-accent-100",
  /** Fehler oder Warnung. */
  danger: "text-danger ring-danger/40",
} as const;

const SIZE = {
  /** In Listenzeilen, neben kleinem Text. */
  sm: "px-1.5 text-[0.6875rem] leading-[1.125rem]",
  /** Neben Überschriften und auf Detailseiten. */
  md: "px-2 py-0.5 text-xs",
} as const;

export type BadgeTone = keyof typeof TONE;
export type BadgeSize = keyof typeof SIZE;

/** Nur Form und Farbe — für Links und Knöpfe, die wie ein Etikett aussehen (dann `link`). */
export function badgeClass({ tone = "neutral", size = "md", link = false }: { tone?: BadgeTone; size?: BadgeSize | null; link?: boolean } = {}): string {
  return `inline-flex max-w-full items-center gap-1 rounded-full font-medium ring-1 ${TONE[tone]} ${size ? SIZE[size] : ""} ${link ? "hover:ring-accent-500" : ""}`;
}

type SpanProps = Omit<ComponentProps<"span">, "children">;

export function Badge({ tone, size, className = "", children, ...rest }: SpanProps & { tone?: BadgeTone; size?: BadgeSize; children: ReactNode }) {
  return (
    <span className={`${badgeClass({ tone, size })} shrink-0 ${className}`} {...rest}>
      {children}
    </span>
  );
}

const COUNT_TONE = {
  /** Zahl gesetzter Filter. */
  accent: "bg-accent-600 text-white",
  /** Überfälliges in der Navigation. */
  danger: "bg-danger text-white dark:text-black",
} as const;

/** Runder Zähler. Was gezählt wird, steht für Screenreader dabei (`sr-only` oder `aria-label`). */
export function CountBadge({ tone = "accent", className = "", children, ...rest }: SpanProps & { tone?: keyof typeof COUNT_TONE; children: ReactNode }) {
  return (
    <span
      className={`inline-flex min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[0.6875rem] font-semibold leading-[1.125rem] ${COUNT_TONE[tone]} ${className}`}
      {...rest}
    >
      {children}
    </span>
  );
}
