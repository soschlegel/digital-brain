import { RepoSettingsPage } from "@/components/git/repo-pages";

import { topicContentCtx } from "../../../../../content";

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function TopicRepoSettingsPage({ params, searchParams }: { params: Promise<{ projectSlug: string; topicSlug: string; repoSlug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await params;
  const sp = await searchParams;
  return <RepoSettingsPage ctx={await topicContentCtx(p.projectSlug, p.topicSlug)} slug={p.repoSlug} saved={one(sp.gespeichert) === "1"} moved={one(sp.verschoben) === "1"} />;
}
