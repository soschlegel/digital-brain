-- Titel in den Volltext: Der erste Abschnitt jeder Quelle (bei Repos: jeder
-- Datei, position 0) trägt zusätzlich den Titel aus metadata.title, mit
-- Gewicht A (ts_rank_cd bewertet Titeltreffer höher). Nur der erste
-- Abschnitt, damit ein Titelwort nicht alle Abschnitte einer Quelle in die
-- Kandidatenliste spült. Rein ergänzend: neue Trigger-Funktion, Trigger
-- reagiert zusätzlich auf metadata/position, vorhandene erste Abschnitte
-- werden nachberechnet (metadata.title ist dort bereits gesetzt).
CREATE OR REPLACE FUNCTION "chunk_tsv_update"() RETURNS trigger AS $$
BEGIN
  NEW."tsv" :=
    setweight(to_tsvector('simple', CASE WHEN NEW."position" = 0 THEN coalesce(NEW."metadata"->>'title', '') ELSE '' END), 'A')
    || to_tsvector('simple', coalesce(NEW."content", ''));
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "Chunk_tsv_trigger" ON "Chunk";
CREATE TRIGGER "Chunk_tsv_trigger" BEFORE INSERT OR UPDATE OF "content", "metadata", "position" ON "Chunk"
  FOR EACH ROW EXECUTE FUNCTION "chunk_tsv_update"();

UPDATE "Chunk" SET "content" = "content" WHERE "position" = 0 AND "metadata" ? 'title';
