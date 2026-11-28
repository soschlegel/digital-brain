import { FilesListPage } from "@/components/content/files-pages";

import { projectContentCtx } from "../../content";

export default async function ProjectFilesPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectSlug } = await params;
  return <FilesListPage ctx={await projectContentCtx(projectSlug)} searchParams={await searchParams} />;
}