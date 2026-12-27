import { ReposListPage } from "@/components/git/repo-list-page";

import { projectContentCtx } from "../../content";

export default async function ProjectReposListPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const p = await params;
  return <ReposListPage ctx={await projectContentCtx(p.projectSlug)} />;
}
