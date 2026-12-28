/**
 * `PublicTopicNotice` für Serverseiten: erscheint nur, wenn der Link des
 * Topics gerade etwas zeigt (`publiclySharedTopicIds`: Schalter an, offen,
 * nicht ruhend). Nur für Topics verwenden, die der Aufrufer schon lesen durfte
 * — denselben Umstand zeigt dort allen das Etikett „Öffentlich geteilt“.
 */
import { publiclySharedTopicIds } from "@/lib/shares/service";

import { PublicTopicNotice } from "./public-topic-notice";

export async function PublicTopicNoticeAt({ topicId, many }: { topicId: string | null; many?: boolean }) {
  if ((await publiclySharedTopicIds([topicId])).size === 0) return null;
  return <PublicTopicNotice many={many} />;
}
