import { NotePage } from "@/components/content/notes-pages";
import { parseLeftAttachments } from "@/lib/content/move-text";

import { topicContentCtx } from "../../../../content";

export default async function TopicNotePage({ params, searchParams }: { params: Promise<{ projectSlug: string; topicSlug: string; noteId: string }>; searchParams: Promise<{ geblieben?: string | string[] }> }) {
  const { projectSlug, topicSlug, noteId } = await params;
  return <NotePage ctx={await topicContentCtx(projectSlug, topicSlug)} noteId={noteId} leftIds={parseLeftAttachments((await searchParams).geblieben)} />;
}