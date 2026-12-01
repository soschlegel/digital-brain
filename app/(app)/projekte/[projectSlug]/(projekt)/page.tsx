import Link from "next/link";

import { ActionForm } from "@/components/action-form";
import { ExportPanel } from "@/components/export/export-panel";
import { MEMBER_ROLE_LABEL } from "@/components/labels";
import { PlaceLlmSettings } from "@/components/llm/place-llm-settings";
import { PlaceEditForm } from "@/components/place-edit-form";
import { ProjectFields } from "@/components/project-fields";
import { countReadableProjectRepos } from "@/lib/git/service";

import { createTopicAction, deleteProjectAction, updateProjectAction } from "../../actions";
import { loadProject } from "../load";

export default async function ProjectOverviewPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const { actor, view } = await loadProject(projectSlug);
  const { project, topics, canManage } = view;
  const repoCount = canManage ? await countReadableProjectRepos(actor, project.id) : 0;

  return (
    <div className="flex flex-col gap-6">
      {project.description && view.role !== "NONE" && <p className="whitespace-pre-line">{project.description}</p>}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Topics</h2>
        {topics.length === 0 ? (
          <p className="muted">Keine Topics.</p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(18rem,100%),1fr))] gap-3" data-testid="topic-list">
            {topics.map((t) => (
              <li key={t.id} className="card">
                <Link href={`/projekte/${project.slug}/topics/${t.slug}`} className="font-medium link">
                  {t.name}
                </Link>
                {t.description && <p className="muted mt-1 line-clamp-2">{t.description}</p>}
                <p className="mt-2 text-xs text-muted">{MEMBER_ROLE_LABEL[view.topicRoles.get(t.id) ?? "NONE"]}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ExportPanel projectId={project.id} kind="Projekt" />

      {canManage && (
        <>
          <section className="card max-w-xl">
            <h2 className="mb-3 font-semibold">Neues Topic</h2>
            <ActionForm action={createTopicAction.bind(null, project.id)} submitLabel="Topic anlegen">
              <ProjectFields idPrefix="new-topic" kind="Topic" />
            </ActionForm>
          </section>

          <section className="card max-w-xl">
            <h2 className="mb-3 font-semibold">Projekt bearbeiten</h2>
            <PlaceEditForm
              action={updateProjectAction.bind(null, project.id)}
              kind="Projekt"
              idPrefix="edit-project"
              defaults={{ name: project.name, slug: project.slug, description: project.description }}
              repoCount={repoCount}
            />
          </section>

          <PlaceLlmSettings actor={actor} projectId={project.id} />

          <section className="card max-w-xl border-danger/30">
            <h2 className="mb-1 font-semibold">Projekt löschen</h2>
            <p className="muted mb-3">Löscht das Projekt mit allen Topics und Inhalten. Nicht umkehrbar.</p>
            <ActionForm
              action={deleteProjectAction.bind(null, project.id)}
              submitLabel="Projekt löschen"
              submitClassName="btn-danger"
              confirm={`Projekt „${project.name}“ mit allen Inhalten wirklich löschen?`}
            >
              {null}
            </ActionForm>
          </section>
        </>
      )}
    </div>
  );
}
