/**
 * Builds the unpacked extension into dist/ and zips it.
 *
 *   bun run build
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { readFileSync, writeFileSync } from "node:fs";

const OUT = "dist";

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

// The puzzle dataset is inlined as gzipped base64, so the puzzle script needs no
// extension API, no web accessible resource and no network at runtime.
const gz = readFileSync("data/puzzles.json.gz");
writeFileSync("data/dataset.b64.js", `export default ${JSON.stringify(gz.toString("base64"))};\n`);

const token = (readFileSync(".env", "utf8").match(/^OMC_REVIEW_TOKEN=(.*)$/m)?.[1] ?? "").trim();
if (!token) console.warn("warning: OMC_REVIEW_TOKEN missing from .env, reviews will fail");

for (const [entry, name, format] of [
  ["src/main.ts", "main.js", "iife"],
  ["src/game.ts", "game.js", "iife"],
  ["src/gamebridge.ts", "gamebridge.js", "iife"],
  ["src/background.ts", "background.js", "esm"],
  ["src/review/review.ts", "review.js", "esm"],
] as const) {
  await Bun.build({
    entrypoints: [entry],
    outdir: OUT,
    naming: name,
    target: "browser",
    format,
    minify: true,
    define: { "process.env.OMC_REVIEW_TOKEN": JSON.stringify(token) },
  });
}

await cp("manifest.json", `${OUT}/manifest.json`);
await cp("src/review/review.html", `${OUT}/review.html`);
await cp("src/review/review.css", `${OUT}/review.css`);

await rm("oh-my-chess.zip", { force: true });
const zip = Bun.spawn(["zip", "-qr", "oh-my-chess.zip", "dist"], { stdout: "inherit" });
await zip.exited;

console.log(`built -> dist/ (main.js ${(readFileSync(`${OUT}/main.js`).length / 1e6).toFixed(2)} MB)`);
