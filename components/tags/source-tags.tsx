/**
 * Stichworte auf der Detailseite einer Notiz, eines Links oder einer Datei.
 * Die Seite hat das Leserecht schon geprüft (getNote/getBookmark/getFile);
 * `canEdit` kommt von dort (im Archiv false — dann nur die Etiketten).
 */
import { tagsOfSources, type TagSourceType } from "@/lib/tags/service";

import { TagEditor } from "./tag-editor";

export async function SourceTags({ type, id, canEdit }: { type: TagSourceType; id: string; canEdit: boolean }) {
  const tags = (await tagsOfSources(type, [id])).get(id) ?? [];
  if (!canEdit && tags.length === 0) return null;
  return <TagEditor type={type} id={id} initial={tags} canEdit={canEdit} />;
}
