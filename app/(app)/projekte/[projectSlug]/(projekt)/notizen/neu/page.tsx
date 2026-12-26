import { NewNotePage } from "@/components/content/notes-edit-pages";

import { projectContentCtx } from "../../../content";

export default async function ProjectNewNotePage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  return <NewNotePage ctx={await projectContentCtx(projectSlug)} />;
}