import { ActionForm } from "@/components/action-form";
import { ProjectFields } from "@/components/project-fields";

import { deleteTopicAction, updateTopicAction } from "../../../actions";
import { loadTopic } from "../../load";

export default async function TopicOverviewPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  const { view, topic, canManage } = await loadTopic(projectSlug, topicSlug);

  return (
    <div className="flex flex-col gap-6">
      {topic.description ? <p className="whitespace-pre-line">{topic.description}</p> : <p className="muted">Keine Beschreibung.</p>}

      {canManage && (
        <section className="card max-w-xl">
          <h2 className="mb-3 font-semibold">Topic bearbeiten</h2>
          <ActionForm action={updateTopicAction.bind(null, topic.id)} submitLabel="Speichern" resetOnSuccess={false}>
            <ProjectFields idPrefix="edit-topic" kind="Topic" defaults={topic} />
          </ActionForm>
        </section>
      )}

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
  );
}
