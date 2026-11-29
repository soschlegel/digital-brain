import { FilePage, versionParam } from "@/components/content/files-pages";

import { projectContentCtx } from "../../../content";

export default async function ProjectFilePage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; fileId: string }>;
  searchParams: Promise<{ version?: string | string[] }>;
}) {
  const { projectSlug, fileId } = await params;
  return <FilePage ctx={await projectContentCtx(projectSlug)} fileId={fileId} version={versionParam((await searchParams).version)} />;
}
