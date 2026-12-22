import type { Metadata } from "next";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { ArchivedBadge } from "@/components/archived-badge";
import { ChevronIcon } from "@/components/shell/icons";
import { hiddenProjectIds } from "@/lib/navigation/hidden";

import { setHiddenFormAction } from "../navigation-actions";
import { CreateDisclosure } from "@/components/create-disclosure";
import { RoleTag } from "@/components/role-tag";
import { PrivateBadge } from "@/components/private-badge";
import { ProjectFields } from "@/components/project-fields";
import { ProjectTile } from "@/components/shell/project-color";
import { Row, RowList } from "@/components/ui/rows";
import { listVisibleProjects, type ProjectView } from "@/lib/access";
import { requirePageActor } from "@/lib/auth/session";
import { projectColorOf } from "@/lib/projects/colors";
import { projectIconOf } from "@/lib/projects/icons";

import { createProjectAction } from "./actions";

export const metadata: Metadata = { title: "Projekte" };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ neu?: string }> }) {
  const actor = await requirePageActor();
  // „+ Projekt“ in der Seitenleiste: Formular gleich offen.
  const openNew = Boolean((await searchParams).neu);
  const [projects, hidden] = await Promise.all([listVisibleProjects(actor), hiddenProjectIds(actor.userId)]);
  // Drei Gruppen: aktiv, archiviert (für alle schreibgeschützt), selbst ausgeblendet — die beiden letzten eingeklappt.
  const shown = projects.filter((v) => !hidden.has(v.project.id) && !v.archived);
  const archived = projects.filter((v) => !hidden.has(v.project.id) && v.archived);
  const hiddenList = projects.filter((v) => hidden.has(v.project.id));

  const rows = (list: ProjectView[], testId: string, opts: { unhide?: boolean } = {}) => (
    <RowList testId={testId} className="max-w-4xl">
      {list.map((v) => (
        <Row
          key={v.project.id}
          href={`/projekte/${v.project.slug}`}
          icon={<ProjectTile color={projectColorOf(v.project)} icon={projectIconOf(v.project)} name={v.project.name} letter size="lg" />}
          title={v.project.name}
          sub={
            <span className="flex flex-col gap-1">
              {v.project.description && <span className="line-clamp-2">{v.project.description}</span>}
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                {/* Archivierte Topics (Regel 7a) zählen nicht mit — sie stehen im Projekt unter „Archivierte Topics“. */}
                {activeTopicCount(v)} {activeTopicCount(v) === 1 ? "Topic" : "Topics"}
                <RoleTag role={v.role} compact archivedManager={v.archived && v.canManage} testId="project-card-role" />
              </span>
            </span>
          }
          aside={
            v.project.isPrivate || v.archived || opts.unhide ? (
              <span className="flex flex-wrap items-center gap-2">
                {v.archived && <ArchivedBadge />}
                {v.project.isPrivate && <PrivateBadge />}
                {opts.unhide && (
                  <form action={setHiddenFormAction}>
                    <input type="hidden" name="projectId" value={v.project.id} />
                    <input type="hidden" name="hidden" value="0" />
                    <button type="submit" className="btn min-h-8 py-1 text-xs" data-testid="project-unhide">
                      Einblenden<span className="sr-only">: {v.project.name}</span>
                    </button>
                  </form>
                )}
              </span>
            ) : undefined
          }
        />
      ))}
    </RowList>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Projekte</h1>
        <HelpLink to="projekte" />
      </div>

      {projects.length === 0 ? (
        <p className="muted">Noch keine Projekte. Lege unten das erste an.</p>
      ) : shown.length === 0 ? (
        <p className="muted">Alle deine Projekte sind archiviert oder ausgeblendet.</p>
      ) : (
        rows(shown, "project-list")
      )}

      {archived.length > 0 && (
        <details className="group max-w-4xl" data-testid="project-archive-section">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
            <ChevronIcon className="transition-transform group-open:rotate-90" />
            Archiv ({archived.length})
            <span className="font-normal">· für alle schreibgeschützt</span>
          </summary>
          <div className="mt-2">{rows(archived, "project-list-archived")}</div>
        </details>
      )}

      {hiddenList.length > 0 && (
        <details className="group max-w-4xl" data-testid="project-hidden-section">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
            <ChevronIcon className="transition-transform group-open:rotate-90" />
            Ausgeblendet ({hiddenList.length})
            <span className="font-normal">· nur für dich</span>
            <HelpLink to="ausblenden" compact label="Hilfe zum Ausblenden" />
          </summary>
          <div className="mt-2">{rows(hiddenList, "project-list-hidden", { unhide: true })}</div>
        </details>
      )}

      <CreateDisclosure label="+ Projekt" defaultOpen={projects.length === 0 || openNew} testId="new-project">
        <h2 className="mb-3 font-semibold">Neues Projekt</h2>
        <ActionForm action={createProjectAction} submitLabel="Projekt anlegen">
          <ProjectFields idPrefix="new-project" kind="Projekt" />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="isPrivate" className="mt-1 h-5 w-5 sm:h-4 sm:w-4" data-testid="new-project-private" />
            <span>
              <span className="font-medium">Privates Projekt</span>
              <span className="block text-xs text-muted">
                Auch Admins sehen keine Inhalte — nur, dass es das Projekt gibt (Name, Eigentümer, Anlagedatum). Hineinschauen kann nur, wen du als Mitglied
                einträgst. Ein Admin kann ein privates Projekt trotzdem löschen.
              </span>
            </span>
          </label>
        </ActionForm>
      </CreateDisclosure>
    </div>
  );
}

function activeTopicCount(v: ProjectView): number {
  return v.topics.filter((t) => !t.archivedAt).length;
}
