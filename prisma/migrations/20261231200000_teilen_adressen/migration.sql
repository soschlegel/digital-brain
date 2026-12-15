-- Adressen öffentlicher Teilen-Links für den Ersteller wieder anzeigbar
-- (Wunsch des Eigentümers vom 15.12.2026). Rein ergänzend: neue, leere
-- Spalte; bestehende Links behalten tokenHash und gelten weiter, ihre
-- Adresse bleibt unbekannt (null). Inhalt nur verschlüsselt
-- (lib/crypto/secret-box.ts, Zweck "share.token").
ALTER TABLE "PublicShare" ADD COLUMN "tokenSealed" TEXT;
