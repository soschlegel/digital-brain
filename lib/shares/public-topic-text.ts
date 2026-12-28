/**
 * Hinweis beim Anlegen und Wiederherstellen in einem öffentlich geteilten
 * Topic (Issue #160) — der eine Wortlaut für Oberfläche
 * (components/shares/public-topic-notice.tsx) und MCP
 * (mcp/tools/public-topic.ts). Ob ein Topic geteilt ist, sagt
 * `publiclySharedTopicIds` (service.ts). Ohne Server-Code, im Browser nutzbar.
 */
export const PUBLIC_TOPIC_TEXT = "Dieses Topic ist öffentlich geteilt. Der Eintrag wird für Besucher mit dem Link sichtbar.";

/** Dasselbe für mehrere Einträge auf einmal (Hochladen, Sammel-Wiederherstellen, fester Eingang). */
export const PUBLIC_TOPIC_TEXT_MANY = "Dieses Topic ist öffentlich geteilt. Die Einträge werden für Besucher mit dem Link sichtbar.";
