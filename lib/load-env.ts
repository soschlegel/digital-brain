import nextEnv from "@next/env";

/**
 * Lädt .env-Dateien nach denselben Regeln wie Next.js — für die Prozesse,
 * die nicht über Next starten (server.ts, Worker, Skripte). Muss als ERSTER
 * Import stehen, damit nachfolgende Module die Variablen schon sehen.
 * Bereits gesetzte Umgebungsvariablen gewinnen (wichtig für E2E und Docker).
 */
nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
