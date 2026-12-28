/**
 * Hinweis der Schreibwerkzeuge, wenn ihr Eintrag in einem öffentlich
 * geteilten Topic liegt (Issue #160): derselbe Satz wie in der Oberfläche,
 * dazu `publicTopic` in den Daten (wie bei `move_item`). Nur für Orte
 * aufrufen, die der Key schon lesen durfte.
 */
import { NOTE_ATTACHMENT_FOLDER } from "@/lib/content/names";
import { PUBLIC_TOPIC_TEXT } from "@/lib/shares/public-topic-text";
import { publiclySharedTopicIds } from "@/lib/shares/service";

export type PublicTopicNote = {
  /** Zeile für den Textteil, mit Zeilenumbruch davor; leer ohne Freigabe. */
  line: string;
  data: { publicTopic: boolean };
};

export async function publicTopicNote(topicId: string | null): Promise<PublicTopicNote> {
  const shared = (await publiclySharedTopicIds([topicId])).size > 0;
  return { line: shared ? `\nPUBLIC: ${PUBLIC_TOPIC_TEXT} Tell the user.` : "", data: { publicTopic: shared } };
}

/** Dateien: Im Ordner der Notiz-Anhänge zeigt der Link nur, was eine Notiz einbindet — der Hinweis kommt dann an der Notiz. */
export function publicTopicFileNote(file: { topicId: string | null; folder: string }): Promise<PublicTopicNote> {
  return publicTopicNote(file.folder === NOTE_ATTACHMENT_FOLDER ? null : file.topicId);
}
