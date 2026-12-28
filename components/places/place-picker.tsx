"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { ArchivedBadge, HiddenBadge } from "@/components/archived-badge";
import { focusSearchOrList, typedCharacter } from "@/components/focus-without-keyboard";
import { revealScroll } from "@/components/menu-fit";
import { CheckIcon, ChevronIcon, CloseIcon, SearchIcon } from "@/components/shell/icons";
import { ProjectTile } from "@/components/shell/project-color";
import { PublicTopicNotice } from "@/components/shares/public-topic-notice";

import { useRecentPlaces } from "./recent-places";
import {
  findPlace,
  highlight,
  isFocusable,
  markPublic,
  pickerRows,
  placeLabel,
  type PickerProject,
  type PickerRow,
} from "@/lib/places/picker";

export type { PickerProject } from "@/lib/places/picker";

const noop = () => () => {};
/** true erst nach der Hydration — vorher (Server-HTML, ohne JavaScript) bleibt das native `<select>`. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

const NARROW = "(max-width: 639px)";
function useNarrow(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(NARROW);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(NARROW).matches,
    () => false,
  );
}

/** Nächster Vorfahr, der selbst scrollt (etwa das begrenzte Menü „Mehr“) — nicht die Seite. */
function scrollBox(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (/^(auto|scroll)$/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null;
}

/** Griff zur Scrollleiste eines Vorfahren von `inside`? Das Ziel des Ereignisses ist dann dieser Vorfahr. */
function onScrollbarAround(e: PointerEvent, inside: HTMLElement | null): boolean {
  const t = e.target;
  if (!(t instanceof HTMLElement) || !inside || !t.contains(inside)) return false;
  const left = t.getBoundingClientRect().left + t.clientLeft;
  return t.scrollHeight > t.clientHeight && (e.clientX >= left + t.clientWidth || e.clientX < left);
}

function Highlighted({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlight(text, query).map((p, i) =>
        p.hit ? (
          <mark key={i} className="rounded-sm bg-amber-200/70 px-0.5 text-inherit dark:bg-amber-400/25">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

type Props = {
  /** Id des Felds (Knopf bzw. `<select>`); die Beschriftung zeigt darauf. */
  id: string;
  /** Name des Formularfelds — derselbe wie beim bisherigen `<select>`. */
  name: string;
  label: string;
  labelClassName?: string;
  projects: PickerProject[];
  /** Gesteuert (z. B. Schnellnotiz); sonst `defaultValue`. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Zuletzt benutzte Orte (Schlüssel `projektId/topicId`, jüngster zuerst). */
  recent?: string[];
  /** Filter: wählbarer leerer Wert oben („Alle Orte“). */
  empty?: { label: string; value: string } | null;
  /**
   * Ohne JavaScript: das bisherige `<select>` (mit Beschriftung) — die
   * Komponente ersetzt es nach der Hydration. Fehlt es, baut sie ein
   * einfaches `<select>` mit einer Gruppe je Projekt.
   */
  fallback?: ReactNode;
  /** Statt eines versteckten Felds `name`: eigene Felder aus dem Wert (Suche: `projekt` und `topic`). */
  renderFields?: (value: string) => ReactNode;
  /** Beschriftung des Orts „direkt am Projekt“ im Baum (Filter: „Ganzes Projekt“). */
  directLabel?: string;
  testId?: string;
  /**
   * Hinweis unter dem Feld, wenn das gewählte Topic öffentlich geteilt ist
   * (`PickerTopic.shared`, nur Schreibziele): Vorgabe `one`, `many` für mehrere
   * Einträge, `none`, wenn das Formular ihn selbst an anderer Stelle zeigt.
   */
  publicNotice?: "one" | "many" | "none";
  /** Gleich nach dem Erscheinen öffnen (z. B. im Dialog „Verschieben …“); mit dem Finger ohne Tastatur wie sonst. */
  autoOpen?: boolean;
};

/**
 * Ortswahl (docs/komponenten/oberflaeche.md#ortswahl): Knopf mit dem
 * gewählten Ort (Farbkachel, „Projekt › Topic“), darunter ein Feld mit
 * Suchfeld (filtert Projekte UND Topics, Treffer hervorgehoben) und Baum
 * (Projekte aufklappbar zu „Direkt am Projekt“ und Topics), oben „Zuletzt
 * benutzt“. Am Handy ein Vollbild-Blatt mit Ebenen (Projekt → Topic).
 *
 * Bedienung nach dem Combobox-Muster der ARIA Authoring Practices: Fokus im
 * Suchfeld (`role="combobox"`, `aria-activedescendant` auf die aktive Zeile
 * im `role="tree"`), Pfeile hoch/runter, rechts/links klappt auf/zu bzw.
 * wechselt die Ebene, Enter wählt, Escape schließt — danach Fokus zurück auf
 * den Knopf. Tippen sucht. Mit dem Finger (`pointer: coarse`) liegt der
 * Fokus beim Öffnen auf dem Baum (gleiche Tasten, `aria-activedescendant`
 * dort) statt im Suchfeld, damit die Bildschirmtastatur die Liste nicht
 * verdeckt; sie kommt erst mit dem Tipp ins Suchfeld.
 *
 * Progressive Verbesserung: Server-HTML und erstes Rendern zeigen das
 * native `<select>`; erst nach der Hydration ersetzt die Komponente es und
 * schreibt in dasselbe Formularfeld (verstecktes Feld, gleicher Name und
 * Wert). Daten kommen einmal vom Server, gefiltert wird im Browser.
 */
export function PlacePicker(props: Props) {
  const hydrated = useHydrated();
  const narrow = useNarrow();
  const uid = useId();
  const [inner, setInner] = useState(props.value ?? props.defaultValue ?? firstValue(props));
  const value = props.value ?? inner;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showHidden, setShowHidden] = useState(false);
  const [level, setLevel] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const tree = useRef<HTMLDivElement>(null);

  const fromLayout = useRecentPlaces();
  const recent = props.recent ?? fromLayout;
  const selected = findPlace(props.projects, value);
  const rows = useMemo(
    () => pickerRows(props.projects, { recent, empty: props.empty ?? null }, { query, expanded, showHidden, level, narrow }),
    [props.projects, recent, props.empty, query, expanded, showHidden, level, narrow],
  );
  const focusable = rows.map((r, i) => (isFocusable(r) ? i : -1)).filter((i) => i >= 0);
  const activeIndex = focusable.includes(active) ? active : (focusable[0] ?? -1);
  const activeRow = activeIndex >= 0 ? rows[activeIndex] : null;
  const rowId = (r: PickerRow) => `${uid}-${r.id}`;
  const treeId = `${uid}-baum`;
  const labelId = `${uid}-label`;
  const valueId = `${uid}-wert`;

  // Aktive Zeile sichtbar halten — nur nach Bedienung mit der Tastatur. Bei
  // jedem Rendern zu rollen verschöbe die Liste unter dem Mauszeiger (ein
  // Klick träfe dann die Zeile darüber).
  const keyScroll = useRef(false);
  useEffect(() => {
    if (!keyScroll.current) return;
    keyScroll.current = false;
    if (open && activeRow) document.getElementById(rowId(activeRow))?.scrollIntoView({ block: "nearest" });
  });

  // In einem begrenzten Menü schnitte dessen Rand das Feld ab: so weit rollen, dass es ganz hineinpasst.
  // Nur beim Öffnen und gleich für die größte Höhe — sonst rutschte die Liste beim Aufklappen unter dem Zeiger weg.
  useEffect(() => {
    const [field, anchor] = [panel.current, button.current];
    if (!open || narrow || !field || !anchor) return;
    const box = scrollBox(field);
    if (!box) return;
    const { top: boxTop, bottom: boxBottom } = box.getBoundingClientRect();
    const { top, height } = field.getBoundingClientRect();
    const full = parseFloat(getComputedStyle(field).maxHeight) || height;
    box.scrollTop += revealScroll({ boxTop, boxBottom, buttonTop: anchor.getBoundingClientRect().top, fieldBottom: top + full });
  }, [open, narrow]);

  // Klick außerhalb schließt (ohne Fokus zu stehlen); die Scrollleiste drumherum zählt nicht als außerhalb.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || button.current?.contains(t) || onScrollbarAround(e, panel.current)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function show() {
    setQuery("");
    setLevel(null);
    // Aufgeklappt startet das Projekt des gewählten Orts.
    setExpanded(new Set(selected ? [selected.project.id] : []));
    setShowHidden(Boolean(selected?.project.hidden));
    setActive(0);
    setOpen(true);
    // Mit Maus sofort tippen; mit dem Finger erst die Liste („Zuletzt benutzt“)
    // zeigen — der Fokus liegt dann auf dem Baum (Pfeile, Enter, Escape gehen
    // weiter), die Tastatur kommt erst mit dem Tipp ins Suchfeld.
    requestAnimationFrame(() => focusSearchOrList(input.current, tree.current));
  }

  const autoOpened = useRef(false);
  useEffect(() => {
    if (!props.autoOpen || !hydrated || autoOpened.current) return;
    autoOpened.current = true;
    show();
    // Nur einmal beim Erscheinen; show() liest den aktuellen Zustand selbst.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, props.autoOpen]);

  function close(focusButton = true) {
    setOpen(false);
    if (focusButton) requestAnimationFrame(() => button.current?.focus());
  }

  function choose(v: string) {
    if (props.value === undefined) setInner(v);
    props.onChange?.(v);
    close();
  }

  function toggleProject(id: string, to?: boolean) {
    setExpanded((s) => {
      const n = new Set(s);
      if (to ?? !n.has(id)) n.add(id);
      else n.delete(id);
      return n;
    });
  }

  function activate(r: PickerRow) {
    if (r.kind === "place") choose(r.place.value);
    else if (r.kind === "empty") choose(r.value);
    else if (r.kind === "toggle") setShowHidden((x) => !x);
    else if (r.kind === "back") {
      setLevel(null);
      setActive(0);
    } else if (r.kind === "project") {
      if (narrow) {
        setLevel(r.project.id);
        setActive(0);
      } else if (!query.trim()) toggleProject(r.project.id);
    }
  }

  function move(delta: number) {
    if (focusable.length === 0) return;
    const pos = Math.max(0, focusable.indexOf(activeIndex));
    setActive(focusable[(pos + delta + focusable.length) % focusable.length]);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLElement>) {
    const r = activeRow;
    keyScroll.current = true;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      move(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(-1);
    } else if (e.key === "Home" && e.ctrlKey) {
      e.preventDefault();
      setActive(focusable[0] ?? 0);
    } else if (e.key === "End" && e.ctrlKey) {
      e.preventDefault();
      setActive(focusable[focusable.length - 1] ?? 0);
    } else if (e.key === "ArrowRight" && r?.kind === "project" && !query.trim()) {
      e.preventDefault();
      if (narrow) activate(r);
      else if (!r.expanded) toggleProject(r.project.id, true);
      else move(1);
    } else if (e.key === "ArrowLeft" && !query.trim() && (r?.kind === "project" || (r?.kind === "place" && r.level === 2) || level)) {
      e.preventDefault();
      if (level) {
        setLevel(null);
        setActive(0);
      } else if (r?.kind === "project" && r.expanded) toggleProject(r.project.id, false);
      else if (r?.kind === "place") {
        const parent = rows.findIndex((x) => x.kind === "project" && x.project.id === r.place.project.id);
        if (parent >= 0) setActive(parent);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (r) activate(r);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }

  const notice = selected?.topic?.shared && props.publicNotice !== "none" ? <PublicTopicNotice many={props.publicNotice === "many"} className="mt-2" /> : null;

  if (!hydrated) {
    return (
      <>
        {props.fallback ?? <NativeSelect {...props} value={value} />}
        {notice}
      </>
    );
  }

  const tile = selected ? <ProjectTile color={selected.project.color} icon={selected.project.icon} name={selected.project.name} size="md" /> : null;
  const shownLabel = selected ? placeLabel(selected) : props.empty && value === props.empty.value ? props.empty.label : "Ort wählen …";

  return (
    <div className="relative" data-testid={props.testId} data-place-picker="1">
      <span id={labelId} className={props.labelClassName ?? "label"}>
        {props.label}
      </span>
      {props.renderFields ? props.renderFields(value) : <input type="hidden" name={props.name} value={value} />}
      <button
        ref={button}
        id={props.id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={`${labelId} ${valueId}`}
        onClick={() => (open ? close(false) : show())}
        onKeyDown={(e) => {
          // Pfeil runter öffnet wie bei einem <select>; Tippen öffnet und sucht.
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            show();
          } else if (!open && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " ") {
            e.preventDefault();
            show();
            setQuery(e.key);
          }
        }}
        className="input flex min-h-11 w-full min-w-0 items-center gap-2 text-left sm:min-h-10"
        data-testid={props.testId ? `${props.testId}-button` : undefined}
        data-value={value}
      >
        {tile}
        <span id={valueId} className="min-w-0 flex-1 truncate">
          {shownLabel}
        </span>
        {selected?.project.archived && <ArchivedBadge compact />}
        <ChevronIcon className="rotate-90 text-muted" />
      </button>

      {open && (
        <div
          ref={panel}
          role="dialog"
          aria-modal={narrow ? true : undefined}
          aria-label={`${props.label}: Ort wählen`}
          className={
            narrow
              ? "fixed inset-0 z-50 flex flex-col overflow-hidden bg-surface pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]"
              : "absolute left-0 right-0 z-40 mt-1 flex max-h-[min(28rem,70vh)] min-w-[18rem] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl"
          }
          data-testid={props.testId ? `${props.testId}-panel` : undefined}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
          }}
          onBlur={(e) => {
            // Fokus verlässt das Feld (Tab): schließen, ohne den Fokus zurückzuholen.
            // Vorfahren wie <main tabIndex={-1}> bekommen den Fokus beim Klick ins Leere — kein Verlassen.
            const to = e.relatedTarget as Node | null;
            if (to && !e.currentTarget.contains(to) && !to.contains(e.currentTarget) && to !== button.current) close(false);
          }}
        >
          <div className="flex items-center gap-2 border-b border-line px-3">
            <SearchIcon size={18} className="text-muted" />
            <input
              ref={input}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={treeId}
              aria-autocomplete="list"
              aria-activedescendant={activeRow ? rowId(activeRow) : undefined}
              aria-label="Projekt oder Topic suchen"
              placeholder="Projekt oder Topic suchen …"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="go"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              className={`min-w-0 flex-1 bg-transparent outline-none ${narrow ? "min-h-14 text-lg" : "min-h-11 text-[0.9375rem]"}`}
              data-testid={props.testId ? `${props.testId}-search` : undefined}
            />
            <button
              type="button"
              onClick={() => close()}
              className="flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm text-muted hover:text-ink"
              aria-label="Schließen"
            >
              {narrow ? "Abbrechen" : <CloseIcon size={16} />}
            </button>
          </div>
          <div
            ref={tree}
            id={treeId}
            role="tree"
            aria-label="Orte"
            // Nur per Skript fokussierbar (Öffnen mit dem Finger); die aktive Zeile zeigt den Fokus.
            tabIndex={-1}
            aria-activedescendant={activeRow ? rowId(activeRow) : undefined}
            onKeyDown={(e) => {
              // Tippen auf einer Hardware-Tastatur: ab ins Suchfeld und suchen.
              const typed = typedCharacter(e);
              if (typed) {
                e.preventDefault();
                setQuery((q) => q + typed);
                setActive(0);
                input.current?.focus();
                return;
              }
              onKeyDown(e);
            }}
            className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-1.5 outline-none"
            data-testid={props.testId ? `${props.testId}-tree` : undefined}
          >
            {rows.map((r, i) => (
              <Row
                key={r.id}
                row={r}
                id={rowId(r)}
                active={i === activeIndex}
                selected={(r.kind === "place" && r.place.value === value) || (r.kind === "empty" && r.value === value)}
                query={query}
                narrow={narrow}
                directLabel={props.directLabel ?? "Direkt am Projekt"}
                onPointer={() => setActive(i)}
                onClick={() => activate(r)}
              />
            ))}
          </div>
          <p className="sr-only" role="status" aria-live="polite">
            {query ? `${rows.filter((r) => r.kind === "place").length} Orte gefunden` : ""}
          </p>
        </div>
      )}
      {/* Nach dem aufklappenden Feld: Das liegt sonst unter dem Hinweis statt unter dem Knopf. */}
      {notice}
    </div>
  );
}

function Row({
  row,
  id,
  active,
  selected,
  query,
  narrow,
  directLabel,
  onPointer,
  onClick,
}: {
  row: PickerRow;
  id: string;
  active: boolean;
  selected: boolean;
  query: string;
  narrow: boolean;
  directLabel: string;
  onPointer: () => void;
  onClick: () => void;
}) {
  const base = `flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 ${narrow ? "min-h-12" : "min-h-10"} ${active ? "bg-accent-50 text-accent-700" : "text-ink"}`;
  if (row.kind === "heading") {
    return (
      <div role="presentation" className="section-label px-2.5 pb-1 pt-2">
        {row.label}
      </div>
    );
  }
  if (row.kind === "toggle" || row.kind === "back" || row.kind === "more" || row.kind === "empty") {
    return (
      <div
        id={id}
        role="treeitem"
        aria-level={1}
        aria-selected={row.kind === "empty" ? selected : false}
        onMouseDown={(e) => e.preventDefault()}
        onMouseMove={onPointer}
        onClick={onClick}
        className={`${base} text-sm ${row.kind === "empty" ? "" : "text-muted"}`}
        data-testid={`picker-${row.kind}`}
      >
        {row.kind === "back" && <ChevronIcon className="rotate-180" />}
        <span className="min-w-0 truncate">{row.label}</span>
      </div>
    );
  }
  if (row.kind === "project") {
    const p = row.project;
    return (
      <div
        id={id}
        role="treeitem"
        aria-level={1}
        aria-expanded={narrow ? undefined : row.expanded}
        aria-selected={false}
        onMouseDown={(e) => e.preventDefault()}
        onMouseMove={onPointer}
        onClick={onClick}
        className={`${base} font-medium`}
        data-testid="picker-project"
        data-name={p.name}
      >
        {!narrow && <ChevronIcon className={`-ml-1 text-muted transition-transform ${row.expanded ? "rotate-90" : ""}`} />}
        <ProjectTile color={p.color} icon={p.icon} name={p.name} size="md" />
        <span className="min-w-0 flex-1 truncate">
          <Highlighted text={p.name} query={query} />
        </span>
        {p.archived ? <ArchivedBadge compact /> : p.hidden ? <HiddenBadge compact /> : null}
        {narrow && <ChevronIcon className="text-muted" />}
      </div>
    );
  }
  const { place } = row;
  const name = place.topic ? place.topic.name : row.level === 2 ? directLabel : place.project.name;
  return (
    <div
      id={id}
      role="treeitem"
      aria-level={row.level}
      aria-selected={selected}
      // Fokus bleibt im Suchfeld (Combobox-Muster), der Klick wählt.
      onMouseDown={(e) => e.preventDefault()}
      onMouseMove={onPointer}
      onClick={onClick}
      className={`${base} ${row.level === 2 ? "pl-10" : ""}`}
      data-testid="picker-place"
      data-value={place.value}
      data-label={placeLabel(place)}
    >
      {row.level === 1 && <ProjectTile color={place.project.color} icon={place.project.icon} name={place.project.name} size="md" />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={`truncate text-sm ${!place.topic && row.level === 2 ? "italic" : ""}`}>
          <Highlighted text={name} query={query} />
        </span>
        {row.withProject && place.topic && (
          <span className="truncate text-xs text-muted">
            <Highlighted text={place.project.name} query={query} />
          </span>
        )}
      </span>
      {row.level === 1 && (place.project.archived ? <ArchivedBadge compact /> : place.project.hidden ? <HiddenBadge compact /> : null)}
      {selected && (
        <CheckIcon className="text-accent-700" />
      )}
    </div>
  );
}

function firstValue(props: Props): string {
  if (props.empty) return props.empty.value;
  for (const p of props.projects) {
    if (p.hidden) continue;
    if (p.direct !== null) return p.direct;
    if (p.topics[0]) return p.topics[0].value;
  }
  return "";
}

/** Rückfall ohne eigenes `fallback`: einfaches `<select>` mit einer Gruppe je Projekt. */
function NativeSelect(props: Props & { value: string }) {
  return (
    <div>
      <label htmlFor={props.id} className={props.labelClassName ?? "label"}>
        {props.label}
      </label>
      <select id={props.id} name={props.name} className="input" defaultValue={props.value} data-testid={props.testId ? `${props.testId}-select` : undefined}>
        {props.empty && <option value={props.empty.value}>{props.empty.label}</option>}
        {props.projects.map((p) => (
          <optgroup key={p.id} label={p.archived ? `${p.name} (archiviert)` : p.name}>
            {p.direct !== null && <option value={p.direct}>{p.name}</option>}
            {p.topics.map((t) => (
              <option key={t.id} value={t.value}>
                {markPublic(`${p.name} › ${t.name}`, t.shared)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
