import { ActionForm } from "@/components/action-form";
import { ExportPanel } from "@/components/export/export-panel";
import { GithubBackupSection } from "@/components/github-backup/github-backup-section";
import { PlaceLlmSettings } from "@/components/llm/place-llm-settings";
import { PlaceEditForm } from "@/components/place-edit-form";
import { TrashIcon } from "@/components/shell/icons";
import { Row, RowIcon, RowList, Section } from "@/components/ui/rows";

import { deleteTopicAction, updateTopicAction } from "../../../actions";
import { loadTopic } from "../../load";

export default async function TopicOverviewPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  const { actor, view, topic, canManage } = await loadTopic(projectSlug, topicSlug);

  return (
    <div className="flex flex-col gap-7">
      {topic.description ? <p className="max-w-3xl whitespace-pre-line">{topic.description}</p> : <p className="muted">Keine Beschreibung.</p>}

      {canManage && (
        <div className="card-columns">
          <section className="card max-w-xl">
            <h2 className="mb-3 font-semibold">Topic bearbeiten</h2>
            <PlaceEditForm
              action={updateTopicAction.bind(null, topic.id)}
              kind="Topic"
              idPrefix="edit-topic"
              defaults={{ name: topic.name, slug: topic.slug, description: topic.description }}
            />
          </section>
          <PlaceLlmSettings actor={actor} projectId={view.project.id} topicId={topic.id} />
        </div>
      )}

      <Section title="Export und Sicherung" className="max-w-3xl">
        <RowList>
          <ExportPanel projectId={view.project.id} topicId={topic.id} kind="Topic" />
          <GithubBackupSection actor={actor} projectId={view.project.id} topicId={topic.id} kind="Topic" />
        </RowList>
      </Section>

      {view.canManage && (
        <Section title="Gefahrenbereich" className="max-w-3xl">
          <RowList>
            <Row
              icon={
                <RowIcon className="text-danger">
                  <TrashIcon size={18} />
                </RowIcon>
              }
              title="Topic löschen"
              sub="Löscht das Topic mit allen Inhalten. Nicht umkehrbar."
              aside={
                <ActionForm
                  action={deleteTopicAction.bind(null, topic.id)}
                  submitLabel="Topic löschen"
                  submitClassName="btn-danger"
                  confirm={`Topic „${topic.name}“ mit allen Inhalten wirklich löschen?`}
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
