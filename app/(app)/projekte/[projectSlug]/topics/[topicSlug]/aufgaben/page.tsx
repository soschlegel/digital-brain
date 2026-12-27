import { TasksListPage } from "@/components/tasks/tasks-pages";
import { parsePlaceTaskFilter, type PlaceTaskParams } from "@/lib/tasks/place-filter";

import { topicContentCtx } from "../../../content";

export default async function TopicTasksPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; topicSlug: string }>;
  searchParams: Promise<PlaceTaskParams>;
}) {
  const { projectSlug, topicSlug } = await params;
  return <TasksListPage ctx={await topicContentCtx(projectSlug, topicSlug)} filter={parsePlaceTaskFilter(await searchParams)} />;
}
