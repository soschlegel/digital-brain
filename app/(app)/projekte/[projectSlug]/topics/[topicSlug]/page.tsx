import { ActionForm } from "@/components/action-form";
import { ExportPanel } from "@/components/export/export-panel";
import { GithubBackupSection } from "@/components/github-backup/github-backup-section";
import { PlaceLlmSettings } from "@/components/llm/place-llm-settings";
import { PlaceEditForm } from "@/components/place-edit-form";

import { deleteTopicAction, updateTopicAction } from "../../../actions";
import { loadTopic } from "../../load";

export default async function TopicOverviewPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  const { actor, view, topic, canManage } = await loadTopic(projectSlug, topicSlug);

  return (
    <div className="flex flex-col gap-6">
      {topic.description ? <p className="whitespace-pre-line">{topic.description}</p> : <p className="muted">Keine Beschreibung.</p>}

      <div className="card-columns">
      <ExportPanel projectId={view.project.id} topicId={topic.id} kind="Topic" />

      <GithubBackupSection actor={actor} projectId={view.project.id} topicId={topic.id} kind="Topic" />

      {canManage && (
        <section className="card max-w-xl">
          <h2 className="mb-3 font-semibold">Topic bearbeiten</h2>
          <PlaceEditForm
            action={updateTopicAction.bind(null, topic.id)}
            kind="Topic"
            idPrefix="edit-topic"
            defaults={{ name: topic.name, slug: topic.slug, description: topic.description }}
          />
        </section>
      )}

      {canManage && <PlaceLlmSettings actor={actor} projectId={view.project.id} topicId={topic.id} />}

      {view.canManage && (
        <section className="card max-w-xl border-danger/30">
          <h2 className="mb-1 font-semibold">Topic löschen</h2>
          <p className="muted mb-3">Löscht das Topic mit allen Inhalten. Nicht umkehrbar.</p>
          <ActionForm
            action={deleteTopicAction.bind(null, topic.id)}
            submitLabel="Topic löschen"
            submitClassName="btn-danger"
            confirm={`Topic „${topic.name}“ mit allen Inhalten wirklich löschen?`}
          >
            {null}
          </ActionForm>
        </section>
      )}
      </div>
    </div>
  );
}
