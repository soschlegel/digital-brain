import { notFound } from "next/navigation";

import { PlaceLlmPage } from "@/components/places/place-settings";

import { loadTopic } from "../../../load";

/** Einstellungen → KI-Auswertung des Topics (nur Verwalter, sonst 404). */
export default async function TopicLlmPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  const { actor, view, topic, canManage, topicArchived } = await loadTopic(projectSlug, topicSlug);
  if (!canManage) notFound();
  return <PlaceLlmPage actor={actor} projectId={view.project.id} topicId={topic.id} archived={view.archived || topicArchived} archivedPlace={view.archived ? "project" : "topic"} />;
}
