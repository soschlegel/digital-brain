"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

/**
 * Auswahlfeld eines Filters der Sammelseite „Aufgaben“. Jede Option kennt
 * ihre fertige Adresse (gebaut auf dem Server aus `taskFilterHref`); die
 * Auswahl navigiert dorthin. `push` statt `replace`, damit der Zurück-Knopf
 * den vorigen Filter wiederherstellt.
 */
export function FilterSelect({
  id,
  label,
  value,
  options,
  testId,
}: {
  id: string;
  label: string;
  value: string;
  options: Array<{ value: string; label: string; href: string }>;
  testId?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label htmlFor={id} className="flex min-w-0 flex-col gap-1 text-xs text-muted">
      {label}
      <select
        id={id}
        className="input min-w-0 text-ink"
        value={value}
        aria-busy={pending || undefined}
        data-testid={testId}
        onChange={(e) => {
          const target = options.find((o) => o.value === e.target.value);
          if (target) start(() => router.push(target.href));
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
