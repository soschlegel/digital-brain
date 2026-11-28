import { FilesListPage } from "@/components/content/files-pages";

import { topicContentCtx } from "../../../content";

export default async function TopicFilesPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; topicSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectSlug, topicSlug } = await params;
  return <FilesListPage ctx={await topicContentCtx(projectSlug, topicSlug)} searchParams={await searchParams} />;
}