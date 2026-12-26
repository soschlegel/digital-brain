import { EditNotePage } from "@/components/content/notes-edit-pages";

import { projectContentCtx } from "../../../../content";

export default async function ProjectEditNotePage({ params }: { params: Promise<{ projectSlug: string; noteId: string }> }) {
  const { projectSlug, noteId } = await params;
  return <EditNotePage ctx={await projectContentCtx(projectSlug)} noteId={noteId} />;
}