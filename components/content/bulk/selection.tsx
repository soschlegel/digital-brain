"use client";

import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";

import { archiveManyAction } from "@/app/(app)/projekte/archive-actions";
import { markInboxManyAction } from "@/app/(app)/projekte/inbox-actions";
import { PublicTopicNotice } from "@/components/shares/public-topic-notice";
import { showToast } from "@/components/ui/toast";
import type { MoveManyReport, MoveManyType } from "@/lib/content/move-many";

import { MoveManyDialog } from "./move-dialog";
import { archiveToast, inboxMarkToast, selectionCountText, toastOfReport, type SelectItem } from "./selection-text";

/**
 * Auswahlmodus der Inhaltslisten (Notizen, Links, Dateien, Grafiken) für
 * Sammelaktionen: „Verschieben …“ (lib/content/move-many.ts), bei Notizen
 * und Links „Archivieren“ bzw. in der Archiv-Ansicht „Wiederherstellen“
 * (lib/content/archive.ts) und — an einem Eingang — „Als gesichtet
 * markieren“ (lib/inbox).
 * Beschreibung: docs/komponenten/oberflaeche.md, Abschnitt „Auswahlmodus“.
 *
 * Progressive Verbesserung: Die Liste kommt fertig vom Server; erst nach der
 * Hydration erscheint „Auswählen“. Ohne JavaScript bleibt die Liste, wie sie
 * ist. Im Modus wählt ein Tipp auf die Zeile aus (statt zu öffnen), jede
 * Zeile bekommt ein Kästchen (≥ 44 px), unten steht eine Leiste mit Zähler
 * und den Aktionen. Weitere Sammelaktionen kommen als weitere Knöpfe in
 * `BulkBar` dazu; Auswahl und Zeilen bleiben gleich.
 *
 * Geblätterte Listen: Die Auswahl gilt immer nur für die gezeigte Seite —
 * eine Sammelaktion trifft nie einen Eintrag, den man gerade nicht sieht.
 * „Alle“ heißt dann „Alle auf dieser Seite“, Blättern leert die Auswahl.
 *
 * Auch in der mittleren Spalte der Notizen-Ansicht (`narrow`).
 */

type Ctx = {
  active: boolean;
  isSelected: (key: string) => boolean;
  toggle: (item: SelectItem) => void;
};

const SelectionContext = createContext<Ctx>({ active: false, isSelected: () => false, toggle: () => undefined });

const noop = () => () => {};
function useHydrated(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

function keyOf(item: { type: string; id: string }): string {
  return `${item.type}:${item.id}`;
}

type ControlCtx = {
  hydrated: boolean;
  active: boolean;
  count: number;
  total: number;
  /** Die Liste hat mehrere Seiten: „Alle“ meint nur diese. */
  paged: boolean;
  start: () => void;
  stop: () => void;
  all: () => void;
  none: () => void;
};

const ControlContext = createContext<ControlCtx | null>(null);

export function SelectionProvider({
  items,
  kind,
  current,
  enabled,
  inbox = false,
  archive,
  restorePublic = false,
  page = 1,
  pages = 1,
  narrow = false,
  children,
}: {
  /** Alle Einträge der gezeigten Seite in Anzeigereihenfolge (für „Alle“). */
  items: SelectItem[];
  /** Art der Liste — „Öffnen“ in der Rückmeldung führt zur Liste dieser Art am Ziel. */
  kind: MoveManyType;
  /** Ort der Liste (fehlt in der Ortswahl). */
  current: { projectId: string; topicId: string | null };
  /** Nur mit Bearbeitungsrecht am Ort (sonst kein „Auswählen“). */
  enabled: boolean;
  /** Ort ist ein Eingang: zweite Sammelaktion „Als gesichtet markieren“. */
  inbox?: boolean;
  /**
   * Notizen und Links: Sammelaktion „Archivieren“ (`archive`) bzw. in der
   * Archiv-Ansicht nur „Wiederherstellen“ (`restore`, dann ohne Verschieben —
   * archivierte Einträge lassen sich nicht verschieben).
   */
  archive?: "archive" | "restore";
  /** Öffentlich geteiltes Topic: Hinweis über „Wiederherstellen“ in der Leiste (nur Archiv-Ansicht). */
  restorePublic?: boolean;
  /** Gezeigte Seite und Zahl der Seiten (lib/pages.ts). */
  page?: number;
  pages?: number;
  /** Liste in einer schmalen Spalte: Die Leiste ist in jeder Breite so knapp wie am Handy. */
  narrow?: boolean;
  children: ReactNode;
}) {
  const hydrated = useHydrated() && enabled;
  const router = useRouter();
  const [active, setActive] = useState(false);
  const [selected, setSelected] = useState<Map<string, SelectItem>>(new Map());
  const [dialog, setDialog] = useState(false);
  const [failures, setFailures] = useState<MoveManyReport | null>(null);
  const [archiveFailures, setArchiveFailures] = useState<Array<{ key: string; title: string | null; reason: string }> | null>(null);
  const [marking, startMarking] = useTransition();

  // Andere Seite: Auswahl verwerfen. Sonst käme sie beim Zurückblättern ungefragt wieder. Der Modus bleibt an.
  const [shownPage, setShownPage] = useState(page);
  if (page !== shownPage) {
    setShownPage(page);
    setSelected(new Map());
  }

  // Nach einem Neuladen fehlen verschobene Einträge in `items` — die Auswahl folgt der Liste.
  const visible = useMemo(() => new Set(items.map(keyOf)), [items]);
  const chosen = useMemo(() => [...selected.values()].filter((i) => visible.has(keyOf(i))), [selected, visible]);

  const toggle = useCallback((item: SelectItem) => {
    setSelected((s) => {
      const n = new Map(s);
      if (n.has(keyOf(item))) n.delete(keyOf(item));
      else n.set(keyOf(item), item);
      return n;
    });
  }, []);

  const ctx = useMemo<Ctx>(() => ({ active, isSelected: (k) => selected.has(k) && visible.has(k), toggle }), [active, selected, visible, toggle]);
  const control = useMemo<ControlCtx>(
    () => ({
      hydrated,
      active,
      count: chosen.length,
      total: items.length,
      paged: pages > 1,
      start: () => {
        setActive(true);
        setFailures(null);
      },
      stop: () => {
        setActive(false);
        setSelected(new Map());
      },
      all: () => setSelected(new Map(items.map((i) => [keyOf(i), i] as const))),
      none: () => setSelected(new Map()),
    }),
    [hydrated, active, chosen.length, items, pages],
  );

  function finished(report: MoveManyReport) {
    setDialog(false);
    setActive(false);
    setSelected(new Map());
    setFailures(report.counts.rejected > 0 || report.entries.some((e) => e.attachments?.failed?.length) ? report : null);
    showToast(toastOfReport(report, kind));
    router.refresh();
  }

  function setArchived() {
    const items = chosen.filter((i) => i.type === "note" || i.type === "link").map(({ type, id }) => ({ type: type as "note" | "link", id }));
    if (items.length === 0 || !archive) return;
    startMarking(async () => {
      const res = await archiveManyAction({ items, archived: archive === "archive" });
      if (!res.ok) {
        showToast({ message: res.error });
        return;
      }
      setActive(false);
      setSelected(new Map());
      const rejected = res.report.entries.filter((e) => e.status === "rejected");
      setArchiveFailures(rejected.length ? rejected.map((e) => ({ key: `${e.type}:${e.id}`, title: e.title, reason: e.reason ?? "" })) : null);
      showToast(archiveToast(res.report));
      router.refresh();
    });
  }

  function markReviewed() {
    const items = chosen.map(({ type, id }) => ({ type, id }));
    if (items.length === 0) return;
    startMarking(async () => {
      const res = await markInboxManyAction({ items });
      if (!res.ok) {
        showToast({ message: res.error });
        return;
      }
      setActive(false);
      setSelected(new Map());
      showToast(inboxMarkToast(res.report));
      router.refresh();
    });
  }

  return (
    <ControlContext.Provider value={control}>
      <SelectionContext.Provider value={ctx}>
        {failures && <MoveFailures report={failures} onClose={() => setFailures(null)} />}
        {archiveFailures && (
          <FailureBox
            heading={`${archiveFailures.length === 1 ? "1 Eintrag wurde" : `${archiveFailures.length} Einträge wurden`} nicht ${archive === "restore" ? "wiederhergestellt" : "archiviert"}:`}
            items={archiveFailures}
            onClose={() => setArchiveFailures(null)}
            testId="archive-failures"
          />
        )}
        {children}
        {active && (
          <>
            {/* Platz, damit die feste Leiste am Handy nicht die letzte Zeile verdeckt. */}
            <div aria-hidden="true" className={`${restorePublic ? "h-44" : "h-20"} sm:hidden`} />
            <BulkBar
              count={chosen.length}
              publicNotice={restorePublic}
              paged={pages > 1}
              onMove={archive === "restore" ? undefined : () => setDialog(true)}
              onCancel={control.stop}
              onReviewed={inbox ? markReviewed : undefined}
              onArchive={archive ? setArchived : undefined}
              archiveLabel={archive === "restore" ? "Wiederherstellen" : "Archivieren"}
              busy={marking}
              narrow={narrow}
            />
          </>
        )}
        {/* Am Ende der Seite: In einer klebenden Spalte (Notizen-Ansicht) läge der Dialog sonst unter den Nachbarn. */}
        {dialog && chosen.length > 0 && createPortal(<MoveManyDialog items={chosen} current={current} onClose={() => setDialog(false)} onDone={finished} />, document.body)}
      </SelectionContext.Provider>
    </ControlContext.Provider>
  );
}

/**
 * Im Kopf des Reiters (components/ui/section-header.tsx): „Auswählen“; im Modus „Alle“, „Keine“ und „Fertig“.
 * Erscheint erst nach der Hydration (ohne JavaScript gibt es keinen Modus).
 */
export function SelectModeButton() {
  const c = useContext(ControlContext);
  if (!c || !c.hydrated || c.total === 0) return null;
  if (!c.active) {
    return (
      <button type="button" className="btn" onClick={c.start} data-testid="select-mode">
        Auswählen
      </button>
    );
  }
  return (
    <div className="flex shrink-0 items-center justify-end gap-2" role="group" aria-label="Auswahl" data-testid="select-controls">
      <button type="button" className="btn" onClick={c.count === c.total ? c.none : c.all} data-testid="select-all">
        {c.count === c.total ? "Keine" : c.paged ? "Alle auf dieser Seite" : "Alle"}
      </button>
      {c.count > 0 && c.count < c.total && (
        <button type="button" className="btn" onClick={c.none} data-testid="select-none">
          Keine
        </button>
      )}
      <button type="button" className="btn" onClick={c.stop} data-testid="select-done">
        Fertig
      </button>
    </div>
  );
}

/** Untere Leiste im Auswahlmodus: Zähler und Aktionen. */
function BulkBar({
  count,
  publicNotice,
  paged,
  onMove,
  onCancel,
  onReviewed,
  onArchive,
  archiveLabel,
  busy,
  narrow,
}: {
  count: number;
  /** Hinweis „öffentlich geteilt“ über den Knöpfen. */
  publicNotice: boolean;
  paged: boolean;
  onMove?: () => void;
  onCancel: () => void;
  onReviewed?: () => void;
  onArchive?: () => void;
  archiveLabel: string;
  busy: boolean;
  narrow: boolean;
}) {
  // Drei Aktionen passen am Handy (390 px) nicht neben den Zähler: dann steht er in einer eigenen Zeile.
  const many = [onMove, onReviewed, onArchive].filter(Boolean).length >= 3;
  return (
    <div
      className="fixed inset-x-0 bottom-[calc(3.875rem+env(safe-area-inset-bottom))] z-40 border-t border-line bg-surface/95 px-4 py-2 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur sm:sticky sm:bottom-4 sm:mt-2 sm:rounded-xl sm:border sm:shadow-lg"
      data-testid="bulk-bar"
    >
      {publicNotice && <PublicTopicNotice many={count !== 1} className="mx-auto mb-2 max-w-3xl" />}
      <div className={`mx-auto flex max-w-3xl items-center gap-2 ${narrow ? "flex-wrap" : many ? "max-sm:flex-wrap" : ""}`}>
        <p className={`min-w-0 flex-1 truncate text-sm font-medium ${narrow ? "basis-full" : many ? "max-sm:basis-full" : ""}`} role="status" aria-live="polite" data-testid="bulk-count">
          {selectionCountText(count)}
          {/* Am Handy fehlt dafür der Platz; dort sagt es der Knopf „Alle auf dieser Seite“. */}
          {paged && count > 0 && <span className={`font-normal text-muted ${narrow ? "hidden" : "max-sm:hidden"}`}> · nur auf dieser Seite</span>}
        </p>
        <button type="button" className={`btn ${narrow ? "hidden" : "max-sm:hidden"}`} onClick={onCancel}>
          Abbrechen
        </button>
        {onReviewed && (
          // Am Handy und in schmalen Spalten kurz („Gesichtet“), damit Zähler und beide Knöpfe in eine Zeile passen.
          <button type="button" className="btn" onClick={onReviewed} disabled={count === 0 || busy} aria-label="Als gesichtet markieren" data-testid="bulk-reviewed">
            <span className={narrow ? "" : "sm:hidden"}>Gesichtet</span>
            <span className={narrow ? "hidden" : "max-sm:hidden"}>Als gesichtet markieren</span>
          </button>
        )}
        {onArchive && (
          <button type="button" className={onMove ? "btn" : "btn-primary"} onClick={onArchive} disabled={count === 0 || busy} data-testid="bulk-archive">
            {archiveLabel}
          </button>
        )}
        {onMove && (
          <button type="button" className="btn-primary" onClick={onMove} disabled={count === 0} data-testid="bulk-move">
            Verschieben …
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Zeile einer Liste, die im Auswahlmodus auswählbar ist. Außerhalb des
 * Modus rendert sie nur ihr Element mit den Kindern (Server-HTML bleibt
 * gleich). Im Modus: Kästchen vorn (Liste) bzw. in der Ecke (Karte) oder als
 * eigene Zelle (Tabelle); ein Tipp irgendwo auf die Zeile wählt aus, statt
 * Links darin zu öffnen.
 */
export function SelectableItem({
  as = "li",
  item,
  className,
  placement = "left",
  children,
  testId,
}: {
  as?: "li" | "tr";
  item: SelectItem;
  className?: string;
  /** `left`: Kästchen vor dem Inhalt (Zeilen), `corner`: oben links über dem Inhalt (Karten). Tabellenzeilen: eigene Zelle. */
  placement?: "left" | "corner";
  children: ReactNode;
  testId?: string;
}) {
  const { active, isSelected, toggle } = useContext(SelectionContext);
  const k = keyOf(item);
  const on = active && isSelected(k);
  const box = active ? <SelectBox item={item} checked={on} onToggle={() => toggle(item)} place={as === "tr" ? "cell" : placement} /> : null;
  const onClickCapture = active
    ? (e: React.MouseEvent) => {
        if ((e.target as HTMLElement).closest("[data-select-box]")) return;
        e.preventDefault();
        e.stopPropagation();
        toggle(item);
      }
    : undefined;
  const cls = `${className ?? ""} ${active ? "cursor-pointer select-none" : ""} ${on ? "bg-accent-50" : ""}`;
  if (as === "tr") {
    return (
      <tr className={cls} onClickCapture={onClickCapture} data-testid={testId} data-selected={active ? on : undefined}>
        {box && <td className="w-12 py-0 pl-1 pr-0 align-middle">{box}</td>}
        {children}
      </tr>
    );
  }
  return (
    <li
      className={`relative ${cls}`}
      style={active && placement === "left" ? { paddingLeft: "3.25rem" } : undefined}
      onClickCapture={onClickCapture}
      data-testid={testId}
      data-selected={active ? on : undefined}
    >
      {box}
      {children}
    </li>
  );
}

/** Kopfzelle für Tabellen (nur im Auswahlmodus). */
export function SelectHeaderCell() {
  const { active } = useContext(SelectionContext);
  return active ? (
    <th className="w-12 px-1 py-2">
      <span className="sr-only">Auswahl</span>
    </th>
  ) : null;
}

const BOX_PLACE = {
  left: "absolute left-1 top-1/2 -translate-y-1/2",
  corner: "absolute left-2 top-2 z-10 rounded-lg bg-surface/90 shadow",
  cell: "",
} as const;

function SelectBox({ item, checked, onToggle, place }: { item: SelectItem; checked: boolean; onToggle: () => void; place: keyof typeof BOX_PLACE }) {
  return (
    <label data-select-box className={`flex h-11 w-11 cursor-pointer items-center justify-center ${BOX_PLACE[place]}`}>
      <input type="checkbox" className="h-5 w-5 cursor-pointer" checked={checked} onChange={onToggle} aria-label={`„${item.title}“ auswählen`} data-testid="select-box" />
    </label>
  );
}

/** Bleibende Liste abgelehnter Einträge einer Sammelaktion (bis „Schließen“), z. B. beim Archivieren. */
function FailureBox({ heading, items, onClose, testId }: { heading: string; items: Array<{ key: string; title: string | null; reason: string }>; onClose: () => void; testId: string }) {
  return (
    <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100" role="status" data-testid={testId}>
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 font-medium">{heading}</p>
        <button type="button" className="-my-2 -mr-2 min-h-11 shrink-0 rounded-md px-2 underline" onClick={onClose}>
          Schließen
        </button>
      </div>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
        {items.map((e) => (
          <li key={e.key} className="[overflow-wrap:anywhere]">
            <span className="font-medium">{e.title ?? "Unbekannter Eintrag"}</span> — {e.reason}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Bleibende Liste der nicht verschobenen Einträge (bis „Schließen“). */
function MoveFailures({ report, onClose }: { report: MoveManyReport; onClose: () => void }) {
  const rejected = report.entries.filter((e) => e.status === "rejected");
  const attachmentFails = report.entries.flatMap((e) => (e.attachments?.failed ?? []).map((a) => ({ ...a, note: e.title })));
  return (
    <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100" role="status" data-testid="move-failures">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 font-medium">
          {rejected.length > 0 ? `${rejected.length === 1 ? "1 Eintrag wurde" : `${rejected.length} Einträge wurden`} nicht verschoben:` : "Nicht alle Anhänge wurden mitgenommen:"}
        </p>
        <button type="button" className="-my-2 -mr-2 min-h-11 shrink-0 rounded-md px-2 underline" onClick={onClose}>
          Schließen
        </button>
      </div>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
        {rejected.map((e) => (
          <li key={`${e.type}:${e.id}`} className="[overflow-wrap:anywhere]">
            <span className="font-medium">{e.title ?? "Unbekannter Eintrag"}</span> — {e.reason}
          </li>
        ))}
        {attachmentFails.map((a) => (
          <li key={`a:${a.id}`} className="[overflow-wrap:anywhere]">
            Anhang <span className="font-medium">{a.name}</span> — {a.reason}
          </li>
        ))}
      </ul>
    </div>
  );
}
