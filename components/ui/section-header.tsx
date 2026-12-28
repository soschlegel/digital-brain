import type { ReactNode } from "react";

import { CreateDisclosure, DisclosureChevron } from "@/components/create-disclosure";
import { HelpLink } from "@/components/HelpLink";
import type { HelpLinkKey } from "@/lib/help/links";

/**
 * Titel eines einzelnen Inhalts (Notiz, Link, Datei, Grafik, Aufgabe): die
 * größte Überschrift seiner Seite. Der Kopf des Orts darüber tritt dort
 * zurück (`COMPACT_TITLE` in components/role-tag.tsx), Überschriften im
 * Markdown-Text darunter stehen eine Stufe tiefer (`Markdown` mit `underTitle`).
 */
export const DETAIL_TITLE = "text-2xl font-semibold leading-tight sm:text-[1.75rem]";

const ACTION = "btn-primary whitespace-nowrap";
/** Am Handy im Auswahlmodus weg: Dort brauchen „Alle/Keine/Fertig“ den Platz. */
const SELECT_HIDE = "max-sm:group-has-[[data-testid=select-controls]]/head:hidden";

/**
 * Kopf eines Reiters (Notizen, Aufgaben, Links, Dateien, Grafiken, Repos,
 * Mitglieder), auf Projekt- und Topic-Ebene gleich: Titel links; rechts Hilfe als „?“,
 * „Auswählen“ (`select`) und als letztes die Hauptaktion. Darunter
 * (`children`) Filter und Schnelleingaben.
 *
 * Hauptaktion entweder `action` (Link oder Knopf, Klasse `SECTION_ACTION`)
 * oder `create`: ein aufklappbares Formular. Das bleibt ein `<details>` (geht
 * ohne JavaScript, behält seinen Zustand). Damit der Knopf in der Kopfzeile
 * sitzt und das Formular trotzdem in voller Breite DARUNTER aufgeht, liegen
 * beide in derselben Rasterzelle; ein unsichtbarer Platzhalter mit derselben
 * Beschriftung hält den Platz rechts frei.
 */
export const SECTION_ACTION = `${ACTION} ${SELECT_HIDE}`;

export function SectionHeader({
  title,
  help,
  select,
  action,
  create,
  children,
}: {
  title: string;
  help: HelpLinkKey;
  /** `SelectModeButton` (nur Listen mit Auswahlmodus). */
  select?: ReactNode;
  action?: ReactNode;
  create?: {
    /** Sichtbarer Knopf, z. B. „+ Link“. */
    label: string;
    testId: string;
    defaultOpen: boolean;
    panelClassName?: string;
    form: ReactNode;
  };
  children?: ReactNode;
}) {
  return (
    <div className="group/head flex min-w-0 flex-col gap-3" data-testid="section-header">
      <div className="grid min-w-0">
        <div className={`col-start-1 row-start-1 flex min-h-11 min-w-0 items-center gap-2 self-start sm:min-h-9 ${create ? "pointer-events-none relative z-10 [&>*]:pointer-events-auto" : ""}`}>
          <h2 className="mr-auto min-w-0 truncate text-lg font-semibold">{title}</h2>
          <HelpLink to={help} compact className={SELECT_HIDE} />
          {select}
          {action}
          {create && (
            <span aria-hidden="true" data-label={create.label} className={`${ACTION} ${SELECT_HIDE} !pointer-events-none invisible before:content-[attr(data-label)]`}>
              <DisclosureChevron className="max-sm:hidden" />
            </span>
          )}
        </div>
        {create && (
          <CreateDisclosure
            label={create.label}
            defaultOpen={create.defaultOpen}
            testId={create.testId}
            className="col-start-1 row-start-1 min-w-0"
            summaryClassName={`${SECTION_ACTION} ml-auto flex w-fit sm:mt-0.5`}
            chevronClassName="max-sm:hidden"
            panelClassName={create.panelClassName ?? "mt-3"}
          >
            {create.form}
          </CreateDisclosure>
        )}
      </div>
      {children}
    </div>
  );
}
