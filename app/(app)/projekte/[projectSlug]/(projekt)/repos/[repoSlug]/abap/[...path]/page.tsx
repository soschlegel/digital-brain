import { RepoAbapObjectPage } from "@/components/git/repo-abap-object-page";

import { projectContentCtx } from "../../../../../content";

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function ProjectRepoAbapObjectPage({ params, searchParams }: { params: Promise<{ projectSlug: string; repoSlug: string; path: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await params;
  const sp = await searchParams;
  return <RepoAbapObjectPage ctx={await projectContentCtx(p.projectSlug)} slug={p.repoSlug} path={p.path} gitRef={one(sp.ref)} />;
}
