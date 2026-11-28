import { FilePage } from "@/components/content/files-pages";

import { projectContentCtx } from "../../../content";

export default async function ProjectFilePage({ params }: { params: Promise<{ projectSlug: string; fileId: string }> }) {
  const { projectSlug, fileId } = await params;
  return <FilePage ctx={await projectContentCtx(projectSlug)} fileId={fileId} />;
}