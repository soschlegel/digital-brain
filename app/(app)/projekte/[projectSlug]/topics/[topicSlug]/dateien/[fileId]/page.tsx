import { FilePage, versionParam } from "@/components/content/files-pages";

import { topicContentCtx } from "../../../../content";

export default async function TopicFilePage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; topicSlug: string; fileId: string }>;
  searchParams: Promise<{ version?: string | string[] }>;
}) {
  const { projectSlug, topicSlug, fileId } = await params;
  return <FilePage ctx={await topicContentCtx(projectSlug, topicSlug)} fileId={fileId} version={versionParam((await searchParams).version)} />;
}
