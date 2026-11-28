import { NotesListPage } from "@/components/content/notes-pages";

import { topicContentCtx } from "../../../content";

export default async function TopicNotesPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  return <NotesListPage ctx={await topicContentCtx(projectSlug, topicSlug)} />;
}