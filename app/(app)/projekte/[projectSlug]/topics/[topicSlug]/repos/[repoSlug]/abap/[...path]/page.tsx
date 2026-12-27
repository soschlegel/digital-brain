import { RepoAbapObjectPage } from "@/components/git/repo-abap-object-page";

import { topicContentCtx } from "../../../../../../content";

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function TopicRepoAbapObjectPage({ params, searchParams }: { params: Promise<{ projectSlug: string; topicSlug: string; repoSlug: string; path: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await params;
  const sp = await searchParams;
  return <RepoAbapObjectPage ctx={await topicContentCtx(p.projectSlug, p.topicSlug)} slug={p.repoSlug} path={p.path} gitRef={one(sp.ref)} />;
}
