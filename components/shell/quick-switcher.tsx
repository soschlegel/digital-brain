"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import type { QuickHit, QuickType } from "@/lib/navigation/quick-switch";
import type { SidebarProject } from "@/lib/navigation/service";
import { demoteQuiet, fullTextHref, matchPages, matchProjects, matchTopics, quietLabel, recentPlaces, type SwitcherPage } from "@/lib/navigation/switcher";

import { SearchIcon } from "./icons";
import { ProjectTile } from "./project-color";

const OPEN_EVENT = "db:schnellwechsler";

/** Öffnet den Schnellwechsler (Knopf „Suchen oder springen …“, Lupe am Handy). */
export function openQuickSwitcher() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

/** Ziel eines Klicks auf einen Link, der auch ohne JavaScript funktioniert (dann geht er zur Suche). */
export function openQuickSwitcherFromLink(e: React.MouseEvent) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  openQuickSwitcher();
}

/** Im Editor (CodeMirror) und anderen bearbeitbaren Flächen gehört Strg+K dem Editor („Link einfügen“). */
function inEditor(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.closest(".cm-editor") !== null);
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

const TYPE_LABEL: Record<QuickType, string> = { NOTE: "Notiz", FILE: "Datei", BOOKMARK: "Link", DIAGRAM: "Grafik", REPO: "Repo", TAG: "Stichwort" };

type Option = { id: string; href: string; label: string; sub?: string; tile?: ReactNode; kind: string };
type Group = { label: string; options: Option[] };

/**
 * Schnellwechsler (docs/komponenten/rag-suche.md#schnellwechsler): Strg+K
 * bzw. ⌘K, „/“ außerhalb von Eingabefeldern, der Knopf „Suchen oder springen
 * …“ und die Lupe am Handy öffnen ihn. Ein modaler `<dialog>` (Fokus bleibt
 * darin, Escape schließt, danach zurück zum Auslöser) mit Kombinationsfeld
 * (`role="combobox"`, Liste `role="listbox"`, aktive Zeile per
 * `aria-activedescendant`).
 *
 * Projekte, Topics und Seiten kommen aus der schon geladenen Navigation,
 * Titel von Inhalten entprellt von `/api/schnellwechsler` (nur Lesbares).
 * Letzte Zeile immer „In allen Inhalten suchen: ‚…‘“ (zur Seite Suche). Titel sind Nutzereingaben
 * und werden nur als Text gerendert.
 */
export function QuickSwitcher({ projects, pages }: { projects: SidebarProject[]; pages: SwitcherPage[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [remote, setRemote] = useState<{ q: string; items: QuickHit[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const uid = useId();
  const listId = `${uid}-liste`;

  // Tastenkürzel und Knöpfe.
  useEffect(() => {
    const show = () => {
      const d = dialog.current;
      if (!d || d.open) {
        input.current?.select();
        return;
      }
      setQuery("");
      setActive(0);
      setRemote(null);
      d.showModal();
      setOpen(true);
      input.current?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const ctrlK = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";
      const slash = e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target);
      if (!ctrlK && !slash) return;
      if (ctrlK && inEditor(e.target)) return;
      e.preventDefault();
      show();
    };
    const onOpen = () => show();
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  // Nach dem Navigieren zu.
  useEffect(() => {
    dialog.current?.close();
  }, [pathname]);

  // Titel von Inhalten: entprellt, ab zwei Zeichen, alte Anfragen abbrechen.
  const q = query.trim();
  useEffect(() => {
    if (!open || q.length < 2) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      fetch(`/api/schnellwechsler?q=${encodeURIComponent(q)}`, { signal: ctrl.signal, headers: { Accept: "application/json" } })
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((data: { items: QuickHit[] }) => setRemote({ q, items: data.items }))
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }, 180);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q, open]);

  const groups = useMemo<Group[]>(() => {
    const projectTile = (p: SidebarProject) => <ProjectTile color={p.color} icon={p.icon} name={p.name} letter size="md" />;
    const placeHref = (p: SidebarProject, t: { slug: string } | null) => `/projekte/${encodeURIComponent(p.slug)}${t ? `/topics/${encodeURIComponent(t.slug)}` : ""}`;
    // Ausgeblendet/archiviert: erreichbar, aber gekennzeichnet und nachrangig.
    const mark = (p: SidebarProject, base: string) => {
      const label = quietLabel(p);
      return label ? `${base} · ${label}` : base;
    };
    const quiet = (p: SidebarProject) => p.hidden || p.archived;
    const topicArchived = (p: SidebarProject, t: { id: string } | null) => !!t && p.topics.some((x) => x.id === t.id && x.archived);
    if (!q) {
      // Archivierte Topics (Regel 7a) wie archivierte Projekte: gekennzeichnet und hinten.
      const recent = demoteQuiet(recentPlaces(projects), (r) => quiet(r.project) || topicArchived(r.project, r.topic));
      const out: Group[] = [];
      if (recent.length)
        out.push({
          label: "Zuletzt besucht",
          options: recent.map((r) => ({
            id: `zuletzt-${r.topic ? `t-${r.topic.id}` : `p-${r.project.id}`}`,
            href: placeHref(r.project, r.topic),
            label: r.topic ? r.topic.name : r.project.name,
            sub: topicArchived(r.project, r.topic) ? `${r.project.name} · archiviert` : mark(r.project, r.topic ? r.project.name : "Projekt"),
            tile: projectTile(r.project),
            kind: r.topic ? "topic" : "project",
          })),
        });
      out.push({
        label: "Bereiche",
        options: pages
          .filter((p) => p.group === "Bereiche")
          .map((p) => ({ id: `seite-${p.href}`, href: p.href, label: p.label, kind: "page" })),
      });
      return out;
    }
    const out: Group[] = [];
    const ps = demoteQuiet(matchProjects(projects, q), quiet);
    if (ps.length) out.push({ label: "Projekte", options: ps.map((p) => ({ id: `p-${p.id}`, href: placeHref(p, null), label: p.name, sub: mark(p, "Projekt"), tile: projectTile(p), kind: "project" })) });
    const ts = demoteQuiet(matchTopics(projects, q), (t) => quiet(t.project) || topicArchived(t.project, t.topic));
    if (ts.length)
      out.push({
        label: "Topics",
        options: ts.map(({ project, topic }) => ({
          id: `t-${topic.id}`,
          href: placeHref(project, topic),
          label: topic.name,
          sub: topicArchived(project, topic) ? `${project.name} · archiviert` : mark(project, project.name),
          tile: projectTile(project),
          kind: "topic",
        })),
      });
    const pg = matchPages(pages, q);
    if (pg.length) out.push({ label: "Seiten", options: pg.map((p) => ({ id: `seite-${p.href}`, href: p.href, label: p.label, sub: p.group === "Bereiche" ? undefined : p.group, kind: "page" })) });
    const all = remote?.q === q ? remote.items : [];
    const hits = all.filter((h) => h.type !== "TAG");
    // Stichworte (lib/tags): eigene Gruppe vor den Inhalten, Ziel ist die Stichwort-Seite.
    const tags = all.filter((h) => h.type === "TAG");
    if (tags.length) out.push({ label: "Stichworte", options: tags.map((h) => ({ id: `tag-${h.id}`, href: h.href, label: h.title, sub: h.place, kind: "tag" })) });
    if (hits.length)
      out.push({
        label: "Inhalte",
        options: hits.map((h) => ({
          id: `i-${h.type}-${h.id}`,
          href: h.href,
          label: h.title,
          sub: `${TYPE_LABEL[h.type]} · ${h.place}${h.mark ? ` · ${h.mark}` : ""}`,
          tile: <ProjectTile color={h.color} icon={h.icon} letter name={h.place} size="md" />,
          kind: "content",
        })),
      });
    out.push({ label: "Suche", options: [{ id: "volltext", href: fullTextHref(q), label: `In allen Inhalten suchen: „${q}“`, kind: "search" }] });
    return out;
  }, [q, projects, pages, remote]);

  const flat = groups.flatMap((g) => g.options);
  // Laufende Nummer jeder Zeile über alle Gruppen (für Pfeiltasten und aria-activedescendant).
  const starts = groups.reduce<number[]>((acc, g, i) => [...acc, i === 0 ? 0 : acc[i - 1] + groups[i - 1].options.length], []);
  const activeIndex = flat.length ? Math.min(active, flat.length - 1) : -1;
  const activeOption = activeIndex >= 0 ? flat[activeIndex] : null;
  const optionId = (o: Option) => `${uid}-${o.id}`;

  // Aktive Zeile sichtbar halten.
  useEffect(() => {
    if (!activeOption) return;
    document.getElementById(optionId(activeOption))?.scrollIntoView({ block: "nearest" });
  });

  function go(o: Option) {
    dialog.current?.close();
    router.push(o.href);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (flat.length ? (Math.min(i, flat.length - 1) + 1) % flat.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (flat.length ? (Math.min(i, flat.length - 1) - 1 + flat.length) % flat.length : 0));
    } else if (e.key === "Home" && e.ctrlKey) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End" && e.ctrlKey) {
      e.preventDefault();
      setActive(Math.max(0, flat.length - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (activeOption) go(activeOption);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-label="Suchen oder springen"
      onClose={() => setOpen(false)}
      // Klick auf den abgedunkelten Rand schließt.
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      className="m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 text-ink backdrop:bg-black/50 sm:mx-auto sm:mt-[12vh] sm:h-auto sm:max-h-[min(36rem,76vh)] sm:w-[min(40rem,92vw)]"
      data-testid="quick-switcher"
    >
      <div className="flex h-full max-h-[inherit] flex-col overflow-hidden bg-surface pt-[env(safe-area-inset-top)] sm:rounded-xl sm:border sm:border-line sm:pt-0 sm:shadow-2xl">
        <div className="flex items-center gap-2 border-b border-line px-3">
          <SearchIcon size={18} className="text-muted" />
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeOption ? optionId(activeOption) : undefined}
            aria-label="Suchen oder springen"
            placeholder="Projekt, Topic, Seite oder Titel …"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            className="min-h-12 min-w-0 flex-1 bg-transparent text-base outline-none sm:text-[0.9375rem]"
            data-testid="quick-switcher-input"
          />
          <button type="button" onClick={() => dialog.current?.close()} className="flex min-h-11 items-center rounded-lg px-2 text-sm text-muted hover:text-ink sm:hidden">
            Abbrechen
          </button>
          <kbd aria-hidden="true" className="hidden rounded border border-line px-1.5 font-sans text-[0.6875rem] text-muted sm:inline">
            Esc
          </kbd>
        </div>
        <div id={listId} role="listbox" aria-label="Treffer" className="min-h-0 flex-1 overflow-y-auto p-1.5" data-testid="quick-switcher-list">
          {groups.map((g, gi) => {
            const gid = `${uid}-gruppe-${gi}`;
            return (
              <div key={g.label} role="group" aria-labelledby={gid} className="pb-1">
                <div id={gid} className="section-label px-2.5 pb-1 pt-2">
                  {g.label}
                </div>
                {g.options.map((o, oi) => {
                  const i = starts[gi] + oi;
                  const selected = i === activeIndex;
                  return (
                    <div
                      key={o.id}
                      id={optionId(o)}
                      role="option"
                      aria-selected={selected}
                      onMouseMove={() => setActive(i)}
                      onClick={() => go(o)}
                      className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5 ${selected ? "bg-accent-50 text-accent-700" : "text-ink"}`}
                      data-testid="quick-switcher-option"
                      data-kind={o.kind}
                      data-href={o.href}
                    >
                      {o.tile ?? (
                        <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted">
                          <SearchIcon size={16} />
                        </span>
                      )}
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-sm font-medium">{o.label}</span>
                        {o.sub && <span className="truncate text-xs text-muted">{o.sub}</span>}
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
        <p className="sr-only" role="status" aria-live="polite">
          {loading ? "Suche läuft …" : q ? `${flat.length} Treffer` : ""}
        </p>
      </div>
    </dialog>
  );
}
