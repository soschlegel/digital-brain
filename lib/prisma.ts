import { availableParallelism } from "node:os";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "@/lib/generated/prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

/**
 * Pool-Einstellungen für den Treiber-Adapter (Prisma 7 hat keine Rust-Engine
 * mehr, verbunden wird über `pg`). Die Werte entsprechen Prisma 6, damit sich
 * Last und Fehlerbild nicht ändern: höchstens 2·CPU+1 Verbindungen (Standard
 * von `connection_limit`) und 10 s Wartezeit auf eine Verbindung (`pool_timeout`; `pg` wartet
 * sonst unbegrenzt). `connection_limit` in DATABASE_URL gilt weiter; `pg`
 * selbst kennt den Parameter nicht, er wird deshalb herausgenommen.
 */
export function poolConfig(connectionString: string | undefined): { connectionString?: string; max: number; connectionTimeoutMillis: number } {
  const fallbackMax = availableParallelism() * 2 + 1;
  if (!connectionString) return { max: fallbackMax, connectionTimeoutMillis: 10_000 };
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    return { connectionString, max: fallbackMax, connectionTimeoutMillis: 10_000 };
  }
  const limit = Number(url.searchParams.get("connection_limit"));
  url.searchParams.delete("connection_limit");
  return {
    connectionString: url.toString(),
    max: Number.isInteger(limit) && limit > 0 ? limit : fallbackMax,
    connectionTimeoutMillis: 10_000,
  };
}

function createPrismaClient(): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg(poolConfig(process.env.DATABASE_URL)),
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

/**
 * Eine Instanz je Prozess. Im Dev-Modus über globalThis gemerkt, damit
 * Hot-Reload keine neuen Verbindungs-Pools aufmacht.
 */
export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

export type Db = PrismaClient | Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
