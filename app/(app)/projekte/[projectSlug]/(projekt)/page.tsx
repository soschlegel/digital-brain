import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { ExportPanel } from "@/components/export/export-panel";
import { GithubBackupSection } from "@/components/github-backup/github-backup-section";
import { CreateDisclosure } from "@/components/create-disclosure";
import { RoleTag } from "@/components/role-tag";
import { PlaceLlmSettings } from "@/components/llm/place-llm-settings";
import { PlaceEditForm } from "@/components/place-edit-form";
import { ProjectFields } from "@/components/project-fields";
import { LockIcon, TrashIcon } from "@/components/shell/icons";
import { Row, RowIcon, RowList, Section } from "@/components/ui/rows";
import { canSetProjectPrivacy } from "@/lib/access";
import { projectColorOf } from "@/lib/projects/colors";
import { countReadableProjectRepos } from "@/lib/git/service";

import { createTopicAction, deleteProjectAction, setProjectPrivacyAction, updateProjectAction } from "../../actions";
import { loadProject } from "../load";

export default async function ProjectOverviewPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const { actor, view } = await loadProject(projectSlug);
  const { project, topics, canManage } = view;
  const repoCount = canManage ? await countReadableProjectRepos(actor, project.id) : 0;

  const color = projectColorOf(project);
  const showPrivacy = canManage && canSetProjectPrivacy(actor, view.ctx);

  return (
    <div className="flex flex-col gap-7">
      {project.description && view.role !== "NONE" && <p className="max-w-3xl whitespace-pre-line">{project.description}</p>}

      <Section title="Topics" testId="topics-section">
        {topics.length === 0 ? (
          <p className="muted">Keine Topics.</p>
        ) : (
          <RowList testId="topic-list">
            {topics.map((t) => {
              const topicRole = view.topicRoles.get(t.id) ?? "NONE";
              return (
                <Row
                  key={t.id}
                  href={`/projekte/${project.slug}/topics/${t.slug}`}
                  icon={<RowIcon>{initialOf(t.name)}</RowIcon>}
                  title={t.name}
                  sub={t.description ? <span className="line-clamp-2">{t.description}</span> : undefined}
                  // Nur wenn das Recht hier anders ist als im Projekt (das steht im Kopf).
                  aside={topicRole !== view.role ? <RoleTag role={topicRole} testId="topic-card-role" /> : undefined}
                />
              );
            })}
          </RowList>
        )}
        {canManage && (
          <CreateDisclosure label="+ Topic" defaultOpen={topics.length === 0} testId="new-topic">
            <h3 className="mb-3 font-semibold">Neues Topic</h3>
            <ActionForm action={createTopicAction.bind(null, project.id)} submitLabel="Topic anlegen">
              <ProjectFields idPrefix="new-topic" kind="Topic" />
            </ActionForm>
          </CreateDisclosure>
        )}
      </Section>

      {canManage && (
        <div className="card-columns">
          <section className="card max-w-xl">
            <h2 className="mb-3 font-semibold">Projekt bearbeiten</h2>
            <PlaceEditForm
              action={updateProjectAction.bind(null, project.id)}
              kind="Projekt"
              idPrefix="edit-project"
              defaults={{ name: project.name, slug: project.slug, description: project.description }}
              repoCount={repoCount}
              color={color}
            />
          </section>

          <PlaceLlmSettings actor={actor} projectId={project.id} />
        </div>
      )}

      <Section title="Export und Sicherung" className="max-w-3xl">
        <RowList>
          <ExportPanel projectId={project.id} kind="Projekt" />
          {view.role !== "NONE" && <GithubBackupSection actor={actor} projectId={project.id} kind="Projekt" />}
          {showPrivacy && (
            <Row
              testId="project-privacy"
              icon={
                <RowIcon>
                  <LockIcon size={18} />
                </RowIcon>
              }
              title={
                <span className="flex items-center gap-2">
                  <span>Privat</span>
                  <HelpLink to="privat" compact label="Hilfe zu privaten Projekten" />
                </span>
              }
              sub={
                project.isPrivate
                  ? "An: Dieses Projekt ist privat. Admins sehen nur, dass es das Projekt gibt (Name, Eigentümer, Anlagedatum), aber keine Inhalte, Topics oder Mitglieder. Löschen kann ein Admin es trotzdem. Nur du als Eigentümer kannst das ändern."
                  : "Aus: Admins sehen die Inhalte dieses Projekts. Privat geschaltet sehen sie nur noch, dass es das Projekt gibt — Mitglieder behalten ihre Rechte."
              }
              aside={
                project.isPrivate ? (
                  <ActionForm
                    action={setProjectPrivacyAction.bind(null, project.id, false)}
                    submitLabel="Nicht mehr privat"
                    submitClassName="btn"
                    confirm={`„${project.name}“ wieder öffnen? Danach sehen Admins alle Inhalte, Topics und Mitglieder dieses Projekts und können es verwalten.`}
                  >
                    {null}
                  </ActionForm>
                ) : (
                  <ActionForm
                    action={setProjectPrivacyAction.bind(null, project.id, true)}
                    submitLabel="Privat schalten"
                    submitClassName="btn"
                    confirm={`„${project.name}“ privat schalten? Bisher hatten Admins Zugriff auf alle Inhalte — was sie schon gesehen oder heruntergeladen haben, lässt sich nicht zurückholen. Ab jetzt sehen sie nur noch Name, Eigentümer und Anlagedatum.`}
                  >
                    {null}
                  </ActionForm>
                )
              }
            />
          )}
        </RowList>
      </Section>

      {canManage && (
        <Section title="Gefahrenbereich" className="max-w-3xl">
          <RowList>
            <Row
              icon={
                <RowIcon className="text-danger">
                  <TrashIcon size={18} />
                </RowIcon>
              }
              title="Projekt löschen"
              sub="Löscht das Projekt mit allen Topics und Inhalten. Nicht umkehrbar."
              aside={
                <ActionForm
                  action={deleteProjectAction.bind(null, project.id)}
                  submitLabel="Projekt löschen"
                  submitClassName="btn-danger"
                  confirm={`Projekt „${project.name}“ mit allen Inhalten wirklich löschen?`}
                >
                  {null}
                </ActionForm>
              }
            />
          </RowList>
        </Section>
      )}
    </div>
  );
}

function initialOf(name: string): string {
  return (name.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase();
}
