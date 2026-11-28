import { RepoSettingsPage } from "@/components/git/repo-pages";

import { projectContentCtx } from "../../../../content";

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function ProjectRepoSettingsPage({ params, searchParams }: { params: Promise<{ projectSlug: string; repoSlug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await params;
  const sp = await searchParams;
  return <RepoSettingsPage ctx={await projectContentCtx(p.projectSlug)} slug={p.repoSlug} saved={one(sp.gespeichert) === "1"} moved={one(sp.verschoben) === "1"} />;
}
