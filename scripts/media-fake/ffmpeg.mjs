#!/usr/bin/env node
// Schein-ffmpeg — NUR für Tests (FFMPEG_BIN=scripts/media-fake/ffmpeg.mjs).
// Schreibt eine stille WAV-Datei (16 kHz, mono, 16 Bit) mit der Länge aus
// `-t` (sonst 10 s, höchstens 60 s) an das Ziel `file:<pfad>` und hält sich
// an die Grenze `-fs`. Prüft nebenbei die Pflicht-Argumente der App.
import { writeFileSync } from "node:fs";

const args = process.argv.slice(2);
if (args.includes("-version")) {
  console.log("ffmpeg version schein");
  process.exit(0);
}
for (const required of ["-nostdin", "-protocol_whitelist", "-format_whitelist"]) {
  if (!args.includes(required)) {
    console.error(`Schein-ffmpeg: ${required} fehlt`);
    process.exit(2);
  }
}
const val = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const seconds = Math.min(60, Number(val("-t")) || 10);
const limit = Number(val("-fs")) || Infinity;
const output = args[args.length - 1].replace(/^file:/, "");
const samples = Math.floor(seconds * 16000);
const dataBytes = Math.min(samples * 2, Math.max(0, limit - 44));
const buf = Buffer.alloc(44 + dataBytes);
buf.write("RIFF", 0, "latin1");
buf.writeUInt32LE(36 + dataBytes, 4);
buf.write("WAVEfmt ", 8, "latin1");
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(1, 22);
buf.writeUInt32LE(16000, 24);
buf.writeUInt32LE(32000, 28);
buf.writeUInt16LE(2, 32);
buf.writeUInt16LE(16, 34);
buf.write("data", 36, "latin1");
buf.writeUInt32LE(dataBytes, 40);
writeFileSync(output, buf);
