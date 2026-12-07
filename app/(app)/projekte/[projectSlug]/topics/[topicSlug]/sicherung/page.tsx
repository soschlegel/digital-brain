import { PlaceBackupPage } from "@/components/places/place-settings";

import { loadTopic } from "../../../load";

/** Einstellungen → Export und Sicherung des Topics (alle, die das Topic sehen). */
export default async function TopicBackupPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  const { actor, view, topic } = await loadTopic(projectSlug, topicSlug);
  return <PlaceBackupPage actor={actor} projectId={view.project.id} topicId={topic.id} kind="Topic" showGithub />;
}
