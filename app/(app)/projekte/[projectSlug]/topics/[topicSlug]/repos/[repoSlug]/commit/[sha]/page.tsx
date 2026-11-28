import { RepoCommitPage } from "@/components/git/repo-pages";

import { topicContentCtx } from "../../../../../../content";

export default async function TopicRepoCommitPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string; repoSlug: string; sha: string }> }) {
  const p = await params;
  return <RepoCommitPage ctx={await topicContentCtx(p.projectSlug, p.topicSlug)} slug={p.repoSlug} sha={p.sha} />;
}
