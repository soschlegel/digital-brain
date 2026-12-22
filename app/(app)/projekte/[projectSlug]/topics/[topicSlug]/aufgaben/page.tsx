import { TasksListPage } from "@/components/tasks/tasks-pages";

import { topicContentCtx } from "../../../content";

export default async function TopicTasksPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; topicSlug: string }>;
  searchParams: Promise<{ wer?: string | string[]; erledigt?: string | string[]; checklisten?: string | string[] }>;
}) {
  const { projectSlug, topicSlug } = await params;
  const sp = await searchParams;
  return <TasksListPage ctx={await topicContentCtx(projectSlug, topicSlug)} mine={sp.wer === "meine"} showDone={sp.erledigt === "1"} showChecklists={sp.checklisten === "1"} />;
}
