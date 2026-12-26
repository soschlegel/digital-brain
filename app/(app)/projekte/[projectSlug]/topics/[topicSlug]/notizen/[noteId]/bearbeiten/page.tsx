import { EditNotePage } from "@/components/content/notes-edit-pages";

import { topicContentCtx } from "../../../../../content";

export default async function TopicEditNotePage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string; noteId: string }> }) {
  const { projectSlug, topicSlug, noteId } = await params;
  return <EditNotePage ctx={await topicContentCtx(projectSlug, topicSlug)} noteId={noteId} />;
}