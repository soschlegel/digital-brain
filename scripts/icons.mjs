#!/usr/bin/env node
// Erzeugt die PNG-Icons der App (Manifest, Apple-Touch-Icon) aus den
// SVG-Quellen in public/icons/. Nur bei Änderungen am Icon nötig; die PNGs
// sind eingecheckt.
//
//   node scripts/icons.mjs
//
// Nutzt `sharp`, das als optionale Abhängigkeit von Next.js ohnehin
// installiert ist (keine eigene Abhängigkeit, nur ein Entwicklerwerkzeug).
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

const dir = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "public", "icons");
const any = readFileSync(join(dir, "icon.svg"));
const maskable = readFileSync(join(dir, "maskable.svg"));

const out = [
  // Manifest „any“: abgerundete Ecken mit Transparenz.
  [any, 192, "icon-192.png"],
  [any, 512, "icon-512.png"],
  // Manifest „maskable“: randlos, das System schneidet die Form zu.
  [maskable, 192, "maskable-192.png"],
  [maskable, 512, "maskable-512.png"],
  // iOS rundet selbst ab und mag keine Transparenz.
  [maskable, 180, "apple-touch-icon.png"],
];
for (const [svg, size, name] of out) {
  await sharp(svg, { density: 300 }).resize(size, size).png({ compressionLevel: 9 }).toFile(join(dir, name));
  console.log(`public/icons/${name} (${size}×${size})`);
}
