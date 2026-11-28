import { NotePage } from "@/components/content/notes-pages";

import { topicContentCtx } from "../../../../content";

export default async function TopicNotePage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string; noteId: string }> }) {
  const { projectSlug, topicSlug, noteId } = await params;
  return <NotePage ctx={await topicContentCtx(projectSlug, topicSlug)} noteId={noteId} />;
}