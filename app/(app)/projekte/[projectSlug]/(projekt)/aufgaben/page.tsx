import { TasksListPage } from "@/components/tasks/tasks-pages";

import { projectContentCtx } from "../../content";

export default async function ProjectTasksPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<{ wer?: string | string[]; erledigt?: string | string[]; checklisten?: string | string[] }>;
}) {
  const { projectSlug } = await params;
  const sp = await searchParams;
  return <TasksListPage ctx={await projectContentCtx(projectSlug)} mine={sp.wer === "meine"} showDone={sp.erledigt === "1"} showChecklists={sp.checklisten === "1"} />;
}
