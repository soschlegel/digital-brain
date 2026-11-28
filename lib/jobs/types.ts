/**
 * Job-Typen und ihre Nutzdaten. Erweiterbar per Declaration Merging — jeder
 * Bereich ergänzt in SEINER Datei, ohne diese hier anzufassen:
 *
 *   declare module "@/lib/jobs/types" {
 *     interface JobPayloads {
 *       "rag.index": { sourceType: "NOTE" | "FILE" | "DIAGRAM" | "REPO"; sourceId: string };
 *     }
 *   }
 *
 * Konvention: "<bereich>.<aufgabe>".
 */
export interface JobPayloads {
  /** Tut nichts; für Tests und Betriebsprüfungen. */
  "system.noop": { note?: string };
}

export type JobType = keyof JobPayloads;

export type JobRecord<T extends JobType = JobType> = {
  id: string;
  type: T;
  payload: JobPayloads[T];
  attempts: number;
  maxAttempts: number;
};
