#!/usr/bin/env node
// Schein-whisper-cli — NUR für Tests (WHISPER_CPP_BIN=scripts/media-fake/whisper.mjs).
// Meldet Fortschritt auf stderr wie `whisper-cli -pp` und schreibt
// `<-of>.json` im Format von `-oj` mit einem festen, selbst ausgedachten
// Text. Steuerung (nur mit Test-Datenbank an Kindprozesse weitergereicht):
//   TRANSCRIBE_TEST_WHISPER_DELAY_MS  Laufzeit (Standard 300 ms)
//   TRANSCRIBE_TEST_WHISPER_FAIL=1    Fehler (Exit 3)
//   TRANSCRIBE_TEST_PROBE_DELAY_MS    Probestart (--help) verzögern (Standard 0)
import { existsSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  await new Promise((r) => setTimeout(r, Number(process.env.TRANSCRIBE_TEST_PROBE_DELAY_MS) || 0));
  console.log("usage: whisper-cli [options] file0 file1 ... (Schein)");
  process.exit(0);
}
const val = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const model = val("-m");
const input = val("-f");
const outBase = val("-of");
if (!model || !input || !outBase || !args.includes("-oj")) {
  console.error("Schein-whisper: -m, -f, -of und -oj sind Pflicht");
  process.exit(2);
}
if (!existsSync(input)) {
  console.error("Schein-whisper: Eingabe fehlt");
  process.exit(2);
}
if (process.env.TRANSCRIBE_TEST_WHISPER_FAIL === "1") {
  console.error("Schein-whisper: absichtlicher Fehler");
  process.exit(3);
}
const delay = Number(process.env.TRANSCRIBE_TEST_WHISPER_DELAY_MS) || 300;
const steps = 10;
for (let i = 1; i <= steps; i++) {
  await new Promise((r) => setTimeout(r, delay / steps));
  process.stderr.write(`whisper_print_progress_callback: progress = ${String(i * 10).padStart(3)}%\n`);
}
const seg = (from, to, text) => ({
  timestamps: { from: "", to: "" },
  offsets: { from, to },
  text,
});
const json = {
  systeminfo: "Schein",
  model: { type: "schein" },
  params: { model, language: val("-l") ?? "de" },
  result: { language: val("-l") === "auto" ? "de" : (val("-l") ?? "de") },
  transcription: [
    seg(0, 3200, " Willkommen zur lokalen Testaufnahme über den Leuchtturm."),
    seg(3200, 7000, " Der Gärtner gießt die Sonnenblumen am Nachmittag."),
    seg(9500, 12000, " Ende der lokalen Aufnahme."),
  ],
};
writeFileSync(`${outBase}.json`, JSON.stringify(json, null, 2));
console.log("[00:00:00.000 --> 00:00:03.200]   Willkommen …");
