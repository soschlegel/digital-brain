/**
 * Misst Abfragepläne, Laufzeiten und Vollständigkeit der Suche mit und ohne
 * Archiv-Filter an einem künstlichen Bestand (Issue #125).
 *
 *   npx tsx scripts/measure-search.ts --db <Datenbank> [--notizen 5000] [--anfragen 12]
 *                                     [--laeufe 5] [--nur-messen] [--plaene] [--einzeln]
 *                                     [--zustand <Text>] [--einstellung name=wert]…
 *
 * --db         Name der Datenbank; muss mit DATABASE_URL übereinstimmen.
 * --notizen    Größe des Bestands; Links, Dateien und Repos wachsen mit.
 * --nur-messen vorhandenen Messbestand behalten statt ihn neu anzulegen.
 * --plaene     je Fall einen vollständigen Plan ausgeben.
 * --einzeln    zusätzlich eine Zeile je Anfrage (Zeit und Treffer der Vektorabfrage).
 * --zustand    nur Archiv-Zustände, deren Name diesen Text enthält (z. B. „üblich“).
 * --einstellung  Datenbank-Einstellung für die wiederholten Abfragen erproben, z. B.
 *              `jit=off` (mehrfach möglich; die Spalte search() bleibt davon unberührt).
 *
 * ACHTUNG: Das Skript füllt und leert die Datenbank. Es läuft deshalb nur auf
 * localhost, nie mit NODE_ENV=production, nie auf der Entwicklungs-, Test- oder
 * E2E-Datenbank und nie, wenn dort andere Inhalte als sein eigener Messbestand liegen.
 *
 * Gemessen werden die Abfragen, die `search()` wirklich stellt: Das Skript
 * schneidet sie am Datenbanktreiber mit und wiederholt sie mit
 * EXPLAIN (ANALYZE, BUFFERS) — es enthält also keine Kopie des SQL. Die
 * Vektoren sind künstlich (ohne Modell), nachgebildet nach den gemessenen
 * Kosinuswerten von e5-small: fremd um 0,76, gleiches Thema um 0,83, gleiche
 * Quelle um 0,89.
 */
import "../lib/load-env";

import { PrismaPg } from "@prisma/adapter-pg";
import { Pool, type PoolClient } from "pg";

import type { Actor } from "../lib/access";
import { PrismaClient } from "../lib/generated/prisma/client";

function option(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
}
const flag = (name: string) => process.argv.includes(`--${name}`);
const count = (name: string, fallback: number): number => {
  const n = Number(option(name) ?? fallback);
  if (!Number.isInteger(n) || n < 1) stop(`--${name} braucht eine ganze Zahl ab 1.`);
  return n;
};
function stop(message: string): never {
  console.error(`[messen] ${message}`);
  process.exit(1);
}

// --- Schutz vor der falschen Datenbank ---------------------------------------
const url = new URL(process.env.DATABASE_URL ?? stop("DATABASE_URL fehlt."));
const dbName = decodeURIComponent(url.pathname.slice(1));
if (process.env.NODE_ENV === "production") stop("Nicht mit NODE_ENV=production.");
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) stop("Nur gegen eine Datenbank auf localhost.");
if (option("db") !== dbName) stop(`--db muss die Datenbank aus DATABASE_URL nennen (dort: ${dbName}). Ihr Inhalt wird überschrieben.`);
if (!/^digitalbrain_[a-z0-9_]+$/.test(dbName) || /_(test|e2e)$/.test(dbName)) stop("Nur gegen eine eigene Paket-Datenbank digitalbrain_<paket>.");

const NOTES = count("notizen", 5000);
const QUERIES = count("anfragen", 12);
const RUNS = count("laeufe", 5);

/** Zu erprobende Einstellungen als SET LOCAL (Name und Wert streng geprüft, weil SET keine Parameter kennt). */
const TRIAL = process.argv.flatMap((a, i) => {
  if (a !== "--einstellung") return [];
  const m = /^([a-z_]+(?:\.[a-z_]+)?)=([a-zA-Z0-9_.]+)$/.exec(process.argv[i + 1] ?? "");
  return m ? [`SET LOCAL ${m[1]} = '${m[2]}'`] : stop("--einstellung braucht name=wert.");
});

// --- Mitschneiden ------------------------------------------------------------
type Statement = { text: string; values: unknown[] };
let captured: Statement[] | null = null;
const pool = new Pool({ connectionString: url.toString(), max: 5 });
pool.on("connect", (client: PoolClient) => {
  const query = client.query.bind(client) as (...args: unknown[]) => unknown;
  (client as { query: unknown }).query = (...args: unknown[]) => {
    const q = args[0] as { text?: string; values?: unknown[] } | string;
    if (captured && typeof q === "object" && q.text) captured.push({ text: q.text, values: q.values ?? (args[1] as unknown[] | undefined) ?? [] });
    return query(...args);
  };
});
// lib/prisma nimmt eine schon vorhandene Instanz — so läuft search() über den Pool oben.
(globalThis as { prisma?: PrismaClient }).prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
const { search } = await import("../lib/rag/search");
const { toVectorLiteral } = await import("../lib/rag/embedder");

// --- Zufall mit festem Startwert (Läufe vergleichbar) ------------------------
let seed = 20261227;
function random(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (n: number) => Math.floor(random() * n);
const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const DIM = 384;
type Vec = number[];
const unit = (v: Vec): Vec => {
  const n = Math.hypot(...v);
  return v.map((x) => x / n);
};
const direction = (): Vec => unit(Array.from({ length: DIM }, gauss));
/** Summe von Richtungen mit Anteilen am Quadrat der Länge — gemeinsame Anteile sind dann der Kosinuswert. */
const mix = (parts: Array<[number, Vec]>): Vec => unit(Array.from({ length: DIM }, (_, i) => parts.reduce((s, [share, v]) => s + Math.sqrt(share) * v[i], 0)));

const THEMES = 60;
const base = direction();
const themes = Array.from({ length: THEMES }, direction);
const passageVector = (theme: number, source: Vec) => mix([[0.76, base], [0.07, themes[theme]], [0.06, source], [0.11, direction()]]);

// --- Wörter: Häufigkeit nach Zipf, dazu je Thema ein eigener Wortschatz -------
const SYLLABLES = "ba be bi bo bu da de di do du fa fe fi ga ge gi go ha he ho ka ke ki ko la le li lo ma me mi mo na ne ni no pa pe po ra re ri ro sa se si so ta te ti to wa we wi zu ze".split(" ");
const word = () => Array.from({ length: 3 + int(2) }, () => SYLLABLES[int(SYLLABLES.length)]).join("");
const common = Array.from({ length: 20_000 }, word);
const themeWords = Array.from({ length: THEMES }, () => Array.from({ length: 200 }, word));
const zipf = <T>(list: T[]): T => list[Math.min(list.length - 1, Math.floor(Math.exp(random() * Math.log(list.length + 1))) - 1)];
const passageText = (theme: number, chars: number) => {
  const out: string[] = [];
  for (let n = 0; n < chars; ) {
    const w = random() < 0.25 ? zipf(themeWords[theme]) : zipf(common);
    out.push(w);
    n += w.length + 1;
  }
  return out.join(" ");
};

// --- Bestand -----------------------------------------------------------------
const PROJECTS = 12;
const TOPICS = 8;
const OWNER = "mess-alles";
const GUEST = "mess-wenige";
const projectId = (p: number) => `mess-p${p}`;
const topicId = (p: number, t: number) => `mess-p${p}-t${t}`;
/** Orte der zweiten Person: drei Topics; zwei davon bleiben auch bei „fast alles archiviert“ aktiv. */
const GUEST_TOPICS = [topicId(0, 0), topicId(0, 1), topicId(1, 0)];

const sql = async (text: string, values: unknown[] = []) => (await pool.query(text, values)).rows as Array<Record<string, unknown>>;

async function assertOwnContent(): Promise<void> {
  const [r] = await sql(`SELECT (SELECT count(*) FROM "Project" WHERE "id" NOT LIKE 'mess-%')::int AS projects, (SELECT count(*) FROM "Chunk" WHERE "id" NOT LIKE 'mess-%')::int AS chunks`);
  if (Number(r.projects) + Number(r.chunks) > 0) stop(`In ${dbName} liegen andere Inhalte (${r.projects} Projekte, ${r.chunks} Abschnitte) — abgebrochen.`);
}

async function insert(table: string, columns: Array<[string, string]>, rows: unknown[][]): Promise<void> {
  if (rows.length === 0) return;
  const arrays = columns.map((_, i) => rows.map((r) => r[i]));
  await pool.query(
    `INSERT INTO "${table}" (${columns.map(([c]) => `"${c}"`).join(", ")}) SELECT ${columns.map(([, type], i) => `u.c${i}::${type}`).join(", ")} FROM unnest(${columns.map((_, i) => `$${i + 1}::text[]`).join(", ")}) AS u(${columns.map((_, i) => `c${i}`).join(", ")})`,
    arrays,
  );
}

async function fill(): Promise<void> {
  const now = new Date().toISOString();
  await sql(`TRUNCATE "Chunk"`);
  await sql(`DELETE FROM "Project" WHERE "id" LIKE 'mess-%'`);
  await sql(`DELETE FROM "User" WHERE "id" LIKE 'mess-%'`);
  for (const id of [OWNER, GUEST]) await sql(`INSERT INTO "User" ("id", "email", "status", "updatedAt") VALUES ($1, $2, 'ACTIVE', now())`, [id, `${id}@test.invalid`]);
  const places: Array<{ p: number; t: number }> = [];
  for (let p = 0; p < PROJECTS; p++) {
    await sql(`INSERT INTO "Project" ("id", "slug", "name", "ownerId", "updatedAt") VALUES ($1, $1, $1, $2, now())`, [projectId(p), OWNER]);
    for (let t = 0; t < TOPICS; t++) {
      await sql(`INSERT INTO "Topic" ("id", "projectId", "slug", "name", "updatedAt") VALUES ($1, $2, $1, $1, now())`, [topicId(p, t), projectId(p)]);
      places.push({ p, t });
    }
  }
  for (const id of GUEST_TOPICS) await sql(`INSERT INTO "TopicMember" ("topicId", "userId", "role", "updatedAt") VALUES ($1, $2, 'VIEWER', now())`, [id, GUEST]);

  // Indizes erst nach dem Füllen bauen: gleiche Definition, ein Vielfaches schneller.
  const indexes = await sql(`SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'Chunk' AND (indexdef LIKE '%USING hnsw%' OR indexdef LIKE '%USING gin%')`);
  if (indexes.length < 2) stop("Vektor- oder Volltextindex fehlt (abgebrochener Lauf?) — Paket-Datenbank neu anlegen.");
  for (const i of indexes) await sql(`DROP INDEX "${String(i.indexname)}"`);

  // Je Topic drei bevorzugte Themen: Orte und Inhalte hängen zusammen wie im echten Bestand.
  const preferred = new Map(places.map((x) => [topicId(x.p, x.t), [int(THEMES), int(THEMES), int(THEMES)]]));
  const plan: Array<{ type: string; n: number; chunks: () => number }> = [
    { type: "NOTE", n: NOTES, chunks: () => 1 + Math.min(11, Math.floor(-1.6 * Math.log(1 - random()))) },
    { type: "BOOKMARK", n: Math.round(NOTES / 5), chunks: () => 1 + int(2) },
    { type: "FILE", n: Math.round(NOTES / 12), chunks: () => 1 + int(14) },
    { type: "REPO", n: Math.max(1, Math.round(NOTES / 600)), chunks: () => 150 + int(300) },
  ];
  const chunkColumns: Array<[string, string]> = [["id", "text"], ["sourceType", `"ChunkSourceType"`], ["sourceId", "text"], ["sourcePath", "text"], ["projectId", "text"], ["topicId", "text"], ["position", "int"], ["content", "text"], ["metadata", "jsonb"], ["embedding", "vector"]];
  const placeColumns: Array<[string, string]> = [["id", "text"], ["projectId", "text"], ["topicId", "text"]];
  try {
    for (const { type, n, chunks } of plan) {
      let sources: unknown[][] = [];
      let rows: unknown[][] = [];
      const flush = async () => {
        if (type === "NOTE") await insert("Note", [...placeColumns, ["title", "text"], ["content", "text"], ["updatedAt", "timestamp"]], sources);
        if (type === "BOOKMARK") await insert("Bookmark", [...placeColumns, ["title", "text"], ["url", "text"], ["updatedAt", "timestamp"]], sources);
        if (type === "FILE") await insert("FileEntry", [...placeColumns, ["name", "text"], ["mimeType", "text"], ["size", "int"], ["sha256", "text"], ["updatedAt", "timestamp"]], sources);
        if (type === "REPO") await insert("Repo", [...placeColumns, ["name", "text"], ["slug", "text"], ["kind", `"RepoKind"`], ["updatedAt", "timestamp"]], sources);
        await insert("Chunk", chunkColumns, rows);
        sources = [];
        rows = [];
      };
      for (let i = 0; i < n; i++) {
        const id = `mess-${type.toLowerCase()}-${i}`;
        const { p, t } = places[int(places.length)];
        const topic = topicId(p, t);
        const own = random() < 0.7 ? preferred.get(topic)![int(3)] : int(THEMES);
        // Gut ein Achtel liegt direkt am Projekt.
        const place = [id, projectId(p), random() < 0.13 ? null : topic];
        const source = direction();
        const texts = Array.from({ length: chunks() }, () => passageText(own, type === "BOOKMARK" ? 300 : 500 + int(900)));
        const title = passageText(own, 25);
        texts.forEach((text, k) => rows.push([`${id}-${k}`, type, id, type === "REPO" ? `src/datei-${Math.floor(k / 4)}.ts` : null, place[1], place[2], k, text, JSON.stringify({ title }), toVectorLiteral(passageVector(own, source))]));
        if (type === "NOTE") sources.push([...place, title, texts.join("\n\n"), now]);
        if (type === "BOOKMARK") sources.push([...place, title, `https://example.com/${id}`, now]);
        if (type === "FILE") sources.push([...place, `${title}.pdf`, "application/pdf", "1000", id, now]);
        if (type === "REPO") sources.push([...place, title, id, "HOSTED", now]);
        if (rows.length >= 1000) await flush();
      }
      await flush();
    }
  } finally {
    // Auch nach einem Fehler: Die Datenbank soll ihre Indizes behalten.
    const client = await pool.connect();
    try {
      await client.query(`SET maintenance_work_mem = '1GB'`);
      await client.query(`SET max_parallel_maintenance_workers = 0`); // /dev/shm im Container ist klein
      for (const i of indexes) {
        const t0 = performance.now();
        await client.query(String(i.indexdef));
        console.log(`Index ${String(i.indexname)} gebaut: ${((performance.now() - t0) / 1000).toFixed(1)} s`);
      }
    } finally {
      client.release(true);
    }
  }
}

// --- Archiv-Zustände ---------------------------------------------------------
const SCENARIOS: Record<string, () => Promise<void>> = {
  "nichts archiviert": async () => {},
  "üblich": async () => {
    await sql(`UPDATE "Project" SET "archivedAt" = now() WHERE "id" = ANY($1)`, [[9, 10].map(projectId)]);
    await sql(`UPDATE "Topic" SET "archivedAt" = now() WHERE "id" = ANY($1)`, [[topicId(1, 0), topicId(2, 3), topicId(3, 5), topicId(5, 1), topicId(6, 6)]]);
    for (const t of ["Note", "Bookmark"]) await sql(`UPDATE "${t}" SET "archivedAt" = now() WHERE abs(hashtext("id")) % 100 < 5`);
  },
  "fast alles (Orte)": async () => {
    await sql(`UPDATE "Project" SET "archivedAt" = now() WHERE "id" LIKE 'mess-%' AND "id" <> $1`, [projectId(0)]);
    await sql(`UPDATE "Topic" SET "archivedAt" = now() WHERE "projectId" = $1 AND "id" <> ALL($2)`, [projectId(0), GUEST_TOPICS]);
  },
  "fast alles (einzeln)": async () => {
    for (const t of ["Note", "Bookmark"]) await sql(`UPDATE "${t}" SET "archivedAt" = now() WHERE abs(hashtext("id")) % 100 < 97`);
  },
};
async function setScenario(name: string): Promise<number> {
  for (const t of ["Project", "Topic", "Note", "Bookmark"]) await sql(`UPDATE "${t}" SET "archivedAt" = NULL WHERE "archivedAt" IS NOT NULL`);
  await SCENARIOS[name]();
  await sql(`VACUUM ANALYZE "Note"`);
  await sql(`VACUUM ANALYZE "Bookmark"`);
  const [r] = await sql(`SELECT count(*) FILTER (WHERE p."archivedAt" IS NOT NULL OR t."archivedAt" IS NOT NULL OR n."archivedAt" IS NOT NULL OR b."archivedAt" IS NOT NULL)::float / count(*) AS share
    FROM "Chunk" c JOIN "Project" p ON p."id" = c."projectId" LEFT JOIN "Topic" t ON t."id" = c."topicId"
    LEFT JOIN "Note" n ON n."id" = c."sourceId" AND c."sourceType" = 'NOTE' LEFT JOIN "Bookmark" b ON b."id" = c."sourceId" AND c."sourceType" = 'BOOKMARK'`);
  return Number(r.share);
}

// --- Messen ------------------------------------------------------------------
type PlanNode = { "Node Type": string; "Index Name"?: string; "Relation Name"?: string; Plans?: PlanNode[]; "Shared Hit Blocks"?: number; "Shared Read Blocks"?: number };
type Explained = { ms: number; rows: number; hit: number; read: number; path: string; plan: string };

/** Weg zur Tabelle Chunk in Kurzform. */
function accessPath(node: PlanNode): string {
  const names: string[] = [];
  const visit = (n: PlanNode) => {
    if (n["Index Name"]?.startsWith("Chunk_")) names.push(n["Index Name"].replace(/^Chunk_|_idx$/g, ""));
    else if (n["Node Type"] === "Seq Scan" && n["Relation Name"] === "Chunk") names.push("sequentiell");
    n.Plans?.forEach(visit);
  };
  visit(node);
  return [...new Set(names)].join("+");
}

/** Führt eine mitgeschnittene Abfrage mit den Sitzungswerten von search() aus (dazu ggf. weitere SET LOCAL). */
async function replay<T>(settings: string[], run: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const s of settings) await client.query(s);
    const out = await run(client);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
async function explain(st: Statement, settings: string[], text = false): Promise<Explained> {
  return replay(settings, async (c) => {
    const res = await c.query({ text: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${st.text}`, values: st.values });
    const root = (res.rows[0]["QUERY PLAN"] as Array<{ Plan: PlanNode & { "Actual Rows": number }; "Execution Time": number; "Planning Time": number }>)[0];
    const plan = text ? (await c.query({ text: `EXPLAIN (ANALYZE, BUFFERS) ${st.text}`, values: st.values })).rows.map((r: Record<string, string>) => r["QUERY PLAN"].slice(0, 400)).join("\n") : "";
    return { ms: root["Execution Time"] + root["Planning Time"], rows: root.Plan["Actual Rows"], hit: root.Plan["Shared Hit Blocks"] ?? 0, read: root.Plan["Shared Read Blocks"] ?? 0, path: accessPath(root.Plan), plan };
  });
}
const quantile = (values: number[], q: number) => {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : NaN;
};
const ms = (v: number) => (v < 10 ? v.toFixed(1) : v.toFixed(0));
const idsOf = (rows: Array<{ id: string }>) => rows.map((r) => r.id);

/** Puffer der Datenbank leeren („kalt“); der Dateicache des Betriebssystems bleibt. */
async function evict(): Promise<void> {
  await sql(`SELECT count(pg_buffercache_evict(bufferid)) FROM pg_buffercache WHERE reldatabase = (SELECT oid FROM pg_database WHERE datname = current_database())`);
}

type Query = { kind: string; text: string; vector: Vec };
/** Anfragen: nah an einer Quelle, nur am Thema, völlig fremd (kein Vektor über der Schwelle). */
function makeQueries(): Query[] {
  return Array.from({ length: QUERIES }, (_, i) => {
    const theme = int(THEMES);
    const kind = ["Thema nah", "Thema nah", "Thema grob", "fremd"][i % 4];
    const vector = kind === "Thema nah" ? mix([[0.77, base], [0.12, themes[theme]], [0.11, direction()]]) : kind === "Thema grob" ? mix([[0.76, base], [0.05, themes[theme]], [0.19, direction()]]) : mix([[0.74, base], [0.26, direction()]]);
    const text = [themeWords[theme][5 + int(40)], themeWords[theme][5 + int(100)], common[200 + int(2000)]].join(" ");
    return { kind, text, vector };
  });
}

await assertOwnContent();
if (!flag("nur-messen")) {
  const t0 = performance.now();
  await fill();
  console.log(`Bestand angelegt in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
}
await sql(`CREATE EXTENSION IF NOT EXISTS pg_buffercache`);
await sql(`VACUUM ANALYZE "Chunk"`);
seed = 4711; // gleiche Anfragen, egal ob der Bestand neu angelegt wurde

const [size] = await sql(`SELECT (SELECT count(*) FROM "Note")::int AS notes, (SELECT count(*) FROM "Bookmark")::int AS links, (SELECT count(*) FROM "FileEntry")::int AS files, (SELECT count(*) FROM "Repo")::int AS repos, (SELECT count(*) FROM "Chunk")::int AS chunks,
  pg_size_pretty(pg_table_size('"Chunk"')) AS tab, pg_size_pretty(pg_relation_size('"Chunk_embedding_hnsw_idx"')) AS hnsw, (SELECT extversion FROM pg_extension WHERE extname = 'vector') AS pgvector, current_setting('server_version') AS pg`);
console.log(`Bestand: ${size.notes} Notizen, ${size.links} Links, ${size.files} Dateien, ${size.repos} Repos = ${size.chunks} Abschnitte (Tabelle ${size.tab}, Vektorindex ${size.hnsw}); PostgreSQL ${size.pg}, pgvector ${size.pgvector}`);

const actors: Array<[string, Actor]> = [
  ["alles", { kind: "session", userId: OWNER, userRole: "USER" }],
  ["3 Topics", { kind: "session", userId: GUEST, userRole: "USER" }],
];
const queries = makeQueries();
const EXACT = ["SET LOCAL enable_indexscan = off", "SET LOCAL enable_indexonlyscan = off"];

console.log("\nZeiten in ms als Median / p95. „Vektor-Treffer“: geliefert / exakt vorhanden (je höchstens 50), in Klammern der schlechteste Anteil einer Anfrage.\n");
console.log("| Archiv | Zugriff | Filter | search() | Vektor warm | Vektor kalt | Seiten | Vektor-Weg | Vektor-Treffer | Volltext warm | Volltext kalt | Volltext-Weg |");
console.log("|---|---|---|---|---|---|---|---|---|---|---|---|");
const plans: string[] = [];
const outliers: string[] = [];
const details: string[] = [];
for (const scenario of Object.keys(SCENARIOS).filter((s) => s.includes(option("zustand") ?? ""))) {
  const share = await setScenario(scenario);
  for (const [who, actor] of actors) {
    for (const excludeArchived of [false, true]) {
      const total: number[] = [], vec: number[] = [], vecCold: number[] = [], text: number[] = [], textCold: number[] = [], pages: number[] = [];
      const vecPaths = new Map<string, number>(), textPaths = new Map<string, number>();
      let got = 0, want = 0, worst = 1;
      for (const [qi, q] of queries.entries()) {
        const run = () => search(actor, { query: q.text, excludeArchived, limit: 20 }, { embedQuery: async () => q.vector });
        captured = [];
        await run();
        const statements: Statement[] = captured;
        captured = null;
        for (let i = 0; i < RUNS; i++) {
          const t0 = performance.now();
          await run();
          total.push(performance.now() - t0);
        }
        const settings = statements.filter((s) => /^\s*SET LOCAL/.test(s.text)).map((s) => s.text).concat(TRIAL);
        const vector = statements.find((s) => s.text.includes(`ORDER BY "embedding" <=>`));
        const fulltext = statements.find((s) => s.text.includes("ts_rank_cd"));
        if (!vector || !fulltext) stop("Abfragen der Suche nicht erkannt — das Skript muss an lib/rag/search.ts angepasst werden.");
        await evict();
        const coldV = await explain(vector, settings);
        vecCold.push(coldV.ms);
        pages.push(coldV.hit + coldV.read);
        await evict();
        textCold.push((await explain(fulltext, TRIAL)).ms);
        let vectorMs = 0;
        for (const [st, set, times, paths] of [[vector, settings, vec, vecPaths], [fulltext, TRIAL, text, textPaths]] as const) {
          await explain(st, [...set]);
          const own: number[] = [];
          for (let i = 0; i < RUNS; i++) {
            const e = await explain(st, [...set]);
            own.push(e.ms);
            if (i === 0) paths.set(e.path, (paths.get(e.path) ?? 0) + 1);
          }
          times.push(...own);
          if (st === vector) vectorMs = quantile(own, 0.5);
          if (Math.max(...own) > 3 * quantile(own, 0.5) && Math.max(...own) > 20) outliers.push(`${scenario}/${who}/${excludeArchived ? "ohne" : "mit"}/Anfrage ${qi + 1}: ${ms(Math.max(...own))} statt ${ms(quantile(own, 0.5))} ms`);
        }
        const found = idsOf(await replay(settings, async (c) => (await c.query(vector.text, vector.values)).rows as Array<{ id: string }>));
        const exact = new Set(idsOf(await replay(EXACT, async (c) => (await c.query(vector.text, vector.values)).rows as Array<{ id: string }>)));
        const ok = found.filter((id) => exact.has(id)).length;
        got += ok;
        want += exact.size;
        if (exact.size) worst = Math.min(worst, ok / exact.size);
        if (flag("einzeln")) details.push(`${scenario} · ${who} · ${excludeArchived ? "ohne" : "mit"} · ${qi + 1} ${q.kind}: ${ms(vectorMs)} ms, ${ok}/${exact.size} (geliefert ${found.length}), ${coldV.path}`);
        if (flag("plaene") && qi === 0) {
          const head = `${scenario} · ${who} · ${excludeArchived ? "ohne" : "mit"} Archiv`;
          plans.push(`### ${head} · Vektor\n${(await explain(vector, settings, true)).plan}`, `### ${head} · Volltext\n${(await explain(fulltext, TRIAL, true)).plan}`);
        }
      }
      const both = (v: number[]) => `${ms(quantile(v, 0.5))} / ${ms(quantile(v, 0.95))}`;
      const ways = (m: Map<string, number>) => [...m].map(([k, n]) => (m.size > 1 ? `${k} (${n}×)` : k)).join(", ");
      console.log(`| ${scenario} (${(share * 100).toFixed(0)} %) | ${who} | ${excludeArchived ? "ohne" : "mit"} | ${both(total)} | ${both(vec)} | ${both(vecCold)} | ${quantile(pages, 0.5)} | ${ways(vecPaths)} | ${got}/${want} (${(worst * 100).toFixed(0)} %) | ${both(text)} | ${both(textCold)} | ${ways(textPaths)} |`);
    }
  }
}
if (outliers.length) console.log(`\nAusreißer (über dem Dreifachen des Medians derselben Anfrage):\n${outliers.map((o) => `- ${o}`).join("\n")}`);
if (details.length) console.log(`\nJe Anfrage (Vektorabfrage):\n${details.join("\n")}`);
if (plans.length) console.log(`\n${plans.join("\n\n")}`);
await pool.end();
process.exit(0);
