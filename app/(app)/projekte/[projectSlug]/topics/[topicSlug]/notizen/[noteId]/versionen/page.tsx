import { NoteVersionsPage } from "@/components/content/notes-pages";
import { intParam } from "@/lib/content/http";

import { topicContentCtx } from "../../../../../content";

export default async function TopicNoteVersionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; topicSlug: string; noteId: string }>;
  searchParams: Promise<{ v?: string }>;
}) {
  const { projectSlug, topicSlug, noteId } = await params;
  const { v } = await searchParams;
  return <NoteVersionsPage ctx={await topicContentCtx(projectSlug, topicSlug)} noteId={noteId} version={intParam(v ?? null)} />;
}