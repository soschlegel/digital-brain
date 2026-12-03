import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { ExportPanel } from "@/components/export/export-panel";
import { GithubBackupSection } from "@/components/github-backup/github-backup-section";
import { CreateDisclosure } from "@/components/create-disclosure";
import { RoleTag } from "@/components/role-tag";
import { PlaceLlmSettings } from "@/components/llm/place-llm-settings";
import { PlaceEditForm } from "@/components/place-edit-form";
import { ProjectFields } from "@/components/project-fields";
import { canSetProjectPrivacy } from "@/lib/access";
import { countReadableProjectRepos } from "@/lib/git/service";

import { createTopicAction, deleteProjectAction, setProjectPrivacyAction, updateProjectAction } from "../../actions";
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
            {topics.map((t) => {
              const topicRole = view.topicRoles.get(t.id) ?? "NONE";
              return (
                <li key={t.id} className="card">
                  <Link href={`/projekte/${project.slug}/topics/${t.slug}`} className="font-medium link">
                    {t.name}
                  </Link>
                  {t.description && <p className="muted mt-1 line-clamp-2">{t.description}</p>}
                  {/* Nur wenn das Recht hier anders ist als im Projekt (das steht im Kopf). */}
                  {topicRole !== view.role && <RoleTag role={topicRole} className="mt-2" testId="topic-card-role" />}
                </li>
              );
            })}
          </ul>
        )}
        {canManage && (
          <CreateDisclosure label="+ Topic" defaultOpen={topics.length === 0} testId="new-topic">
            <h3 className="mb-3 font-semibold">Neues Topic</h3>
            <ActionForm action={createTopicAction.bind(null, project.id)} submitLabel="Topic anlegen">
              <ProjectFields idPrefix="new-topic" kind="Topic" />
            </ActionForm>
          </CreateDisclosure>
        )}
      </section>

      <div className="card-columns">
      <ExportPanel projectId={project.id} kind="Projekt" />

      {view.role !== "NONE" && <GithubBackupSection actor={actor} projectId={project.id} kind="Projekt" />}

      {canManage && (
        <>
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

          {canSetProjectPrivacy(actor, view.ctx) && (
            <section className="card max-w-xl" data-testid="project-privacy">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">Privat</h2>
                <HelpLink to="privat" />
              </div>
              {project.isPrivate ? (
                <>
                  <p className="muted mb-3">
                    Dieses Projekt ist <strong>privat</strong>: Admins sehen nur, dass es das Projekt gibt (Name, Eigentümer, Anlagedatum), aber keine Inhalte,
                    Topics oder Mitglieder. Löschen kann ein Admin es trotzdem. Nur du als Eigentümer kannst das ändern.
                  </p>
                  <ActionForm
                    action={setProjectPrivacyAction.bind(null, project.id, false)}
                    submitLabel="Nicht mehr privat"
                    submitClassName="btn"
                    confirm={`„${project.name}“ wieder öffnen? Danach sehen Admins alle Inhalte, Topics und Mitglieder dieses Projekts und können es verwalten.`}
                  >
                    {null}
                  </ActionForm>
                </>
              ) : (
                <>
                  <p className="muted mb-3">
                    Privat geschaltet sehen Admins nur noch, dass es das Projekt gibt — Inhalte bleiben ihnen verborgen. Mitglieder behalten ihre Rechte.
                  </p>
                  <ActionForm
                    action={setProjectPrivacyAction.bind(null, project.id, true)}
                    submitLabel="Privat schalten"
                    submitClassName="btn"
                    confirm={`„${project.name}“ privat schalten? Bisher hatten Admins Zugriff auf alle Inhalte — was sie schon gesehen oder heruntergeladen haben, lässt sich nicht zurückholen. Ab jetzt sehen sie nur noch Name, Eigentümer und Anlagedatum.`}
                  >
                    {null}
                  </ActionForm>
                </>
              )}
            </section>
          )}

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
    </div>
  );
}
