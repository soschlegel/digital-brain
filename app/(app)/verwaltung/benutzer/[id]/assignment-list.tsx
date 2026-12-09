"use client";

import type { MemberRole } from "@/lib/generated/prisma/browser";
import Link from "next/link";
import { startTransition, useActionState, useState } from "react";

import { MEMBER_ROLE_LABEL } from "@/components/labels";
import type { ActionState } from "@/lib/action";
import type { RoleSource } from "@/lib/access/db";

type Act = (state: ActionState, form: FormData) => Promise<ActionState>;

export type AssignmentTopic = {
  id: string;
  name: string;
  slug: string;
  topicRole: MemberRole | null;
  effective: MemberRole;
  source: RoleSource;
};

export type AssignmentProject = {
  id: string;
  name: string;
  slug: string;
  projectRole: MemberRole | null;
  effective: MemberRole;
  source: RoleSource;
  isOwner: boolean;
  visible: boolean;
  topics: AssignmentTopic[];
  resetAction: Act;
};

const PROJECT_OPTIONS = ["NONE", "VIEWER", "EDITOR", "MANAGER"] as const;
const TOPIC_OPTIONS = ["INHERIT", "NONE", "VIEWER", "EDITOR", "MANAGER"] as const;
const INHERIT_LABEL = "Wie Projekt (geerbt)";

function optionLabel(value: string): string {
  return value === "INHERIT" ? INHERIT_LABEL : MEMBER_ROLE_LABEL[value as MemberRole];
}

/** „Bearbeiten – vom Projekt geerbt“ usw.: wirksame Rolle samt Herkunft. */
function effectiveText(role: MemberRole, source: RoleSource): string {
  const label = MEMBER_ROLE_LABEL[role];
  switch (source) {
    case "admin":
      return `${label} – als Admin`;
    case "owner":
      return `${label} – als Eigentümer`;
    case "topic":
      return `${label} – eigene Topic-Rolle`;
    case "project":
      return `${label} – vom Projekt geerbt`;
    default:
      return label;
  }
}

function projectSummary(p: AssignmentProject, overrides: number): string {
  let role: string;
  if (p.source === "admin") role = "Verwalten (Admin)";
  else if (p.isOwner) role = "Eigentümer";
  else if (p.projectRole) role = MEMBER_ROLE_LABEL[p.projectRole];
  else role = p.visible ? "Nur einzelne Topics" : "Kein Zugriff";
  if (overrides === 0) return role;
  return `${role} · ${overrides === 1 ? "1 Topic weicht ab" : `${overrides} Topics weichen ab`}`;
}

/**
 * Eine Auswahl mit eigenem Speichern-Knopf je Zeile: Am Handy bleibt jede
 * Änderung für sich (kein Sammelformular, das beim Scrollen verloren geht),
 * und der Knopf ist erst aktiv, wenn sich etwas geändert hat.
 */
function RoleForm(props: {
  action: Act;
  hidden: { name: string; value: string };
  current: string;
  options: readonly string[];
  label: string;
  testId: string;
  /** Rückfrage vor dem Speichern dieses Werts (oder null). */
  confirmFor?: (value: string) => string | null;
}) {
  const [state, formAction, pending] = useActionState(props.action, { ok: false });
  const [value, setValue] = useState(props.current);
  // Neuer Stand vom Server (nach dem Speichern oder „Abweichungen entfernen“): Auswahl nachziehen.
  const [seen, setSeen] = useState(props.current);
  if (seen !== props.current) {
    setSeen(props.current);
    setValue(props.current);
  }
  const dirty = value !== props.current;

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      data-testid={props.testId}
      // Selbst absenden statt <form action>: React setzt Formulare nach einer
      // Form-Action zurück, die gesteuerte Auswahl zeigte dann den Ausgangswert.
      onSubmit={(e) => {
        e.preventDefault();
        const question = props.confirmFor?.(value);
        if (question && !window.confirm(question)) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <input type="hidden" name={props.hidden.name} value={props.hidden.value} />
      <select name="role" value={value} onChange={(e) => setValue(e.target.value)} aria-label={props.label} className="input w-auto max-w-full">
        {props.options.map((o) => (
          <option key={o} value={o}>
            {optionLabel(o)}
          </option>
        ))}
      </select>
      <button type="submit" className="btn" disabled={!dirty || pending}>
        {pending ? "…" : "Speichern"}
      </button>
      {state.error && (
        <span role="alert" className="text-sm text-danger">
          {state.error}
        </span>
      )}
      {state.ok && !dirty && state.message && (
        <span role="status" className="text-sm text-muted">
          {state.message}
        </span>
      )}
    </form>
  );
}

/**
 * „Topic-Abweichungen entfernen“: bleibt stehen, auch wenn es nichts mehr
 * zu entfernen gibt (dann gesperrt) — so bleibt die Rückmeldung sichtbar.
 */
function ResetForm({ action, overrides, question }: { action: Act; overrides: number; question: string }) {
  const [state, formAction, pending] = useActionState(action, { ok: false });
  return (
    <form
      action={formAction}
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        if (!window.confirm(question)) e.preventDefault();
      }}
    >
      <button type="submit" className="btn" disabled={overrides === 0 || pending}>
        {pending ? "…" : "Topic-Abweichungen entfernen"}
      </button>
      {state.error && (
        <span role="alert" className="text-sm text-danger">
          {state.error}
        </span>
      )}
      {state.ok && state.message && (
        <span role="status" className="text-sm text-muted">
          {state.message}
        </span>
      )}
      {!state.ok && overrides === 0 && <span className="text-xs text-muted">Alle Topics wie Projekt.</span>}
    </form>
  );
}

function ProjectItem({ p, userLabel, setProjectRole, setTopicRole }: { p: AssignmentProject; userLabel: string; setProjectRole: Act; setTopicRole: Act }) {
  const overrides = p.topics.filter((t) => t.topicRole !== null).length;
  const locked = p.isOwner;
  const topicOnly = !p.projectRole && !locked && p.source !== "admin" && p.topics.some((t) => t.topicRole && t.topicRole !== "NONE");

  return (
    <li data-testid={`assignment-project-${p.slug}`}>
      <details className="rounded-lg border border-line bg-surface">
        <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
          <span className="min-w-0 break-words font-medium">{p.name}</span>
          <span className="text-sm text-muted" data-testid="assignment-summary">
            {projectSummary(p, overrides)}
          </span>
        </summary>
        <div className="flex flex-col gap-4 border-t border-line px-4 py-3">
          {locked ? (
            <p className="text-sm" data-testid="assignment-owner-note">
              <strong>Eigentümer</strong> dieses Projekts: hat hier immer alle Rechte (<strong>Verwalten</strong>), in jedem Topic. Das lässt sich nicht
              ändern.
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">Rolle im Projekt</span>
              <RoleForm
                action={setProjectRole}
                hidden={{ name: "projectId", value: p.id }}
                current={p.projectRole ?? "NONE"}
                options={PROJECT_OPTIONS}
                label={`Rolle im Projekt ${p.name}`}
                testId="assignment-project-role"
                confirmFor={(v) =>
                  v === "NONE" && overrides > 0
                    ? `Projekt-Rolle entfernen? Die eigenen Rollen in ${overrides === 1 ? "einem Topic" : `${overrides} Topics`} bleiben bestehen — ${userLabel} sieht dann vom Projekt nur den Namen und diese Topics. „Topic-Abweichungen entfernen“ nimmt auch sie weg.`
                    : null
                }
              />
              <p className="text-xs text-muted">Gilt für Inhalte am Projekt und für alle Topics, auch für neue, solange dort „{INHERIT_LABEL}“ steht.</p>
            </div>
          )}

          {topicOnly && (
            <p className="rounded-md border border-line p-2 text-sm" data-testid="assignment-topic-only">
              Keine Projekt-Rolle: {userLabel} sieht vom Projekt nur den Namen und die Topics mit eigener Rolle.
            </p>
          )}

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Topics</span>
            {p.topics.length === 0 ? (
              <p className="muted">Noch keine Topics. Neue Topics übernehmen die Rolle im Projekt.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-line">
                {p.topics.map((t) => (
                  <li key={t.id} className="flex flex-col gap-1 py-2" data-testid={`assignment-topic-${t.slug}`}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="min-w-0 break-words text-sm">{t.name}</span>
                      <span className="text-xs text-muted" data-testid="topic-effective">
                        Wirksam: {effectiveText(t.effective, t.source)}
                      </span>
                    </div>
                    {!locked && (
                      <RoleForm
                        action={setTopicRole}
                        hidden={{ name: "topicId", value: t.id }}
                        current={t.topicRole ?? "INHERIT"}
                        options={TOPIC_OPTIONS}
                        label={`Rolle im Topic ${t.name}`}
                        testId="assignment-topic-role"
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!locked && p.topics.length > 0 && (
              <ResetForm
                action={p.resetAction}
                overrides={overrides}
                question={`Alle eigenen Topic-Rollen von ${userLabel} in „${p.name}“ entfernen? Danach gilt in jedem Topic die Rolle im Projekt.`}
              />
            )}
            <Link href={`/projekte/${p.slug}/mitglieder`} className="link text-sm">
              Mitglieder des Projekts
            </Link>
          </div>
        </div>
      </details>
    </li>
  );
}

/**
 * Zuordnungen eines Nutzers: alle Projekte der Instanz, eingeklappt, mit
 * Suche nach dem Namen. Die Werte kommen fertig bewertet vom Server
 * (describeUserAccess in lib/access) — hier wird nichts nachgerechnet.
 */
export function AssignmentList(props: { userLabel: string; projects: AssignmentProject[]; setProjectRole: Act; setTopicRole: Act }) {
  const [query, setQuery] = useState("");
  const [onlyWithAccess, setOnlyWithAccess] = useState(false);
  const q = query.trim().toLocaleLowerCase("de");
  const shown = props.projects.filter(
    (p) =>
      (!q || p.name.toLocaleLowerCase("de").includes(q) || p.topics.some((t) => t.name.toLocaleLowerCase("de").includes(q))) &&
      (!onlyWithAccess || p.visible),
  );

  if (props.projects.length === 0) return <p className="muted">Es gibt noch keine Projekte.</p>;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <label className="label" htmlFor="assignment-filter">
            Projekt oder Topic suchen
          </label>
          <input id="assignment-filter" type="search" value={query} onChange={(e) => setQuery(e.target.value)} className="input" autoComplete="off" />
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyWithAccess} onChange={(e) => setOnlyWithAccess(e.target.checked)} className="h-4 w-4" />
          Nur Projekte mit Zugriff
        </label>
      </div>
      <p className="text-xs text-muted" data-testid="assignment-count">
        {shown.length === props.projects.length
          ? props.projects.length === 1
            ? "1 Projekt"
            : `${shown.length} Projekte`
          : `${shown.length} von ${props.projects.length} Projekten`}
      </p>
      <ul className="flex flex-col gap-2" data-testid="assignment-list">
        {shown.map((p) => (
          <ProjectItem key={p.id} p={p} userLabel={props.userLabel} setProjectRole={props.setProjectRole} setTopicRole={props.setTopicRole} />
        ))}
      </ul>
    </div>
  );
}
