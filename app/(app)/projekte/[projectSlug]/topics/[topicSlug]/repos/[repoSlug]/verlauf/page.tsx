import { RepoLogPage } from "@/components/git/repo-log-page";

import { topicContentCtx } from "../../../../../content";

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function TopicRepoLogPage({ params, searchParams }: { params: Promise<{ projectSlug: string; topicSlug: string; repoSlug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await params;
  const sp = await searchParams;
  return <RepoLogPage ctx={await topicContentCtx(p.projectSlug, p.topicSlug)} slug={p.repoSlug} gitRef={one(sp.ref)} path={one(sp.pfad)} page={one(sp.seite)} />;
}
