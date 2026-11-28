import { NotePage } from "@/components/content/notes-pages";

import { projectContentCtx } from "../../../content";

export default async function ProjectNotePage({ params }: { params: Promise<{ projectSlug: string; noteId: string }> }) {
  const { projectSlug, noteId } = await params;
  return <NotePage ctx={await projectContentCtx(projectSlug)} noteId={noteId} />;
}