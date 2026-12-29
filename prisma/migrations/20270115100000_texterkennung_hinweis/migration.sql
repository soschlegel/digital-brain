-- Meldung der Texterkennung bleibt erhalten, wenn danach das Bildmodell liest (Issue #173). Rein ergänzend.
ALTER TABLE "FileOcr" ADD COLUMN "ocrMessage" TEXT;
