import { ReposListPage } from "@/components/git/repo-list-page";

import { topicContentCtx } from "../../../content";

export default async function TopicReposListPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const p = await params;
  return <ReposListPage ctx={await topicContentCtx(p.projectSlug, p.topicSlug)} />;
}
