import type { JobPayloads, JobRecord, JobType } from "@/lib/jobs/types";

export type JobContext = {
  /** Wird beim Beenden (SIGTERM) ausgelöst — lange Handler sollten ihn beachten. */
  signal: AbortSignal;
  log: (msg: string) => void;
};

export type JobHandler<T extends JobType = JobType> = (payload: JobPayloads[T], job: JobRecord<T>, ctx: JobContext) => Promise<void>;

/** Typ → Funktion. Jeder Bereich liefert seine eigene Teil-Map (worker/handlers/<bereich>.ts). */
export type JobHandlerMap = { [T in JobType]?: JobHandler<T> };
