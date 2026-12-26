import { TasksListPage } from "@/components/tasks/tasks-pages";
import { parsePlaceTaskFilter, type PlaceTaskParams } from "@/lib/tasks/place-filter";

import { projectContentCtx } from "../../content";

export default async function ProjectTasksPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<PlaceTaskParams>;
}) {
  const { projectSlug } = await params;
  return <TasksListPage ctx={await projectContentCtx(projectSlug)} filter={parsePlaceTaskFilter(await searchParams)} />;
}
