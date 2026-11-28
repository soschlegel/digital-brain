import { FilePage } from "@/components/content/files-pages";

import { topicContentCtx } from "../../../../content";

export default async function TopicFilePage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string; fileId: string }> }) {
  const { projectSlug, topicSlug, fileId } = await params;
  return <FilePage ctx={await topicContentCtx(projectSlug, topicSlug)} fileId={fileId} />;
}