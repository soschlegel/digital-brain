import { NewNotePage } from "@/components/content/notes-edit-pages";

import { topicContentCtx } from "../../../../content";

export default async function TopicNewNotePage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  return <NewNotePage ctx={await topicContentCtx(projectSlug, topicSlug)} />;
}