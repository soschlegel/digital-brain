import { notFound } from "next/navigation";

import { TopicProfile } from "@/components/places/place-settings";

import { loadTopic } from "../../../load";

/** Einstellungen → Profil des Topics (Topic-Verwalter; Löschen nur Projekt-Verwalter). */
export default async function TopicProfilePage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  const { view, topic, canManage, topicArchived, canArchive } = await loadTopic(projectSlug, topicSlug);
  if (!canManage) notFound();
  return <TopicProfile topic={topic} canDelete={view.canManage} archived={view.archived} topicArchived={topicArchived} canArchive={canArchive} />;
}
