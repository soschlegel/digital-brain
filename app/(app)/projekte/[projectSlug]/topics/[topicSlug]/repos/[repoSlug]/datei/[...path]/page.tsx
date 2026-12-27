import { RepoFilePage } from "@/components/git/repo-file-page";

import { topicContentCtx } from "../../../../../../content";

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function TopicRepoFilePage({ params, searchParams }: { params: Promise<{ projectSlug: string; topicSlug: string; repoSlug: string; path: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await params;
  const sp = await searchParams;
  return <RepoFilePage ctx={await topicContentCtx(p.projectSlug, p.topicSlug)} slug={p.repoSlug} path={p.path} gitRef={one(sp.ref)} lines={one(sp.zeilen)} view={one(sp.ansicht)} />;
}
