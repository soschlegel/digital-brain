import { RepoCommitPage } from "@/components/git/repo-commit-page";

import { projectContentCtx } from "../../../../../content";

export default async function ProjectRepoCommitPage({ params }: { params: Promise<{ projectSlug: string; repoSlug: string; sha: string }> }) {
  const p = await params;
  return <RepoCommitPage ctx={await projectContentCtx(p.projectSlug)} slug={p.repoSlug} sha={p.sha} />;
}
