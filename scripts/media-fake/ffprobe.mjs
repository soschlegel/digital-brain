#!/usr/bin/env node
// Schein-ffprobe — NUR für Tests (FFPROBE_BIN=scripts/media-fake/ffprobe.mjs).
// Liest die Dauer aus einem WAV-Kopf (sonst TRANSCRIBE_TEST_DURATION bzw.
// 10 s). Eine Datei, die mit "KEINTON" beginnt, hat keine Tonspur; eine mit
// "KAPUTT" ist unlesbar (Exit 1).
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
if (args.includes("-version")) {
  console.log("ffprobe version schein");
  process.exit(0);
}
const input = args[args.length - 1].replace(/^file:/, "");
const buf = readFileSync(input);
const head = buf.subarray(0, 16).toString("latin1");
if (head.startsWith("KAPUTT")) {
  console.error("Invalid data found when processing input");
  process.exit(1);
}
let duration = Number(process.env.TRANSCRIBE_TEST_DURATION) || 10;
if (head.startsWith("RIFF") && buf.length >= 44) {
  const byteRate = buf.readUInt32LE(28);
  // "data"-Block suchen
  let off = 12;
  while (off + 8 <= buf.length) {
    const id = buf.toString("latin1", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === "data") {
      duration = Math.min(size, buf.length - off - 8) / byteRate;
      break;
    }
    off += 8 + size;
  }
}
const streams = head.startsWith("KEINTON") ? [{ codec_type: "video" }] : [{ codec_type: "audio" }];
process.stdout.write(JSON.stringify({ streams, format: { duration: duration.toFixed(6) } }));
