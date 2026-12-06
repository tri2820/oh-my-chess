/**
 * Builds the unpacked extension into dist/ and zips it.
 *
 * The puzzle dataset is inlined as gzipped base64, so the shipped script needs
 * no extension APIs, no web accessible resources and no network at all.
 *
 *   bun run build
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { readFileSync, writeFileSync } from "node:fs";

const OUT = "dist";

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const gz = readFileSync("data/puzzles.json.gz");
writeFileSync("data/dataset.b64.js", `export default ${JSON.stringify(gz.toString("base64"))};\n`);

await Bun.build({
  entrypoints: ["src/main.ts"],
  outdir: OUT,
  naming: "main.js",
  target: "browser",
  format: "iife",
  minify: true,
});

await cp("manifest.json", `${OUT}/manifest.json`);

await rm("oh-my-chess.zip", { force: true });
const zip = Bun.spawn(["zip", "-qr", "oh-my-chess.zip", "dist"], { stdout: "inherit" });
await zip.exited;

console.log(`built -> dist/ (main.js ${(readFileSync(`${OUT}/main.js`).length / 1e6).toFixed(2)} MB)`);
