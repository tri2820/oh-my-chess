/**
 * Builds the unpacked extension into dist/ and zips it.
 *
 *   bun run build
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { readFileSync, writeFileSync } from "node:fs";

const OUT = "dist";

/** The review service URL and token live in .env, never in the source. */
function env() {
  const out: Record<string, string> = {};
  try {
    for (const line of readFileSync(".env", "utf8").split("\n")) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
      if (match) out[match[1]!] = match[2]!.trim();
    }
  } catch {}
  return out;
}

const vars = env();
const define = {
  "process.env.OMC_REVIEW_URL": JSON.stringify(
    vars.OMC_REVIEW_URL ?? "https://tri2820--omc-review-api.us-east.modal.run/",
  ),
  "process.env.OMC_REVIEW_TOKEN": JSON.stringify(vars.OMC_REVIEW_TOKEN ?? ""),
};

if (!vars.OMC_REVIEW_TOKEN) {
  console.warn("warning: OMC_REVIEW_TOKEN is not set in .env, reviews will be rejected");
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

// The puzzle dataset is inlined as gzipped base64, so the puzzle script needs no
// extension API, no web accessible resource and no network at runtime.
const gz = readFileSync("data/puzzles.json.gz");
writeFileSync("data/dataset.b64.js", `export default ${JSON.stringify(gz.toString("base64"))};\n`);

for (const [entry, name] of [
  ["src/main.ts", "main.js"],
  ["src/background.ts", "background.js"],
  ["src/reviewgate.ts", "reviewgate.js"],
  ["src/reviewframe.ts", "reviewframe.js"],
  ["src/reviewrelay.ts", "reviewrelay.js"],
] as const) {
  await Bun.build({
    entrypoints: [entry],
    outdir: OUT,
    naming: name,
    target: "browser",
    format: "iife",
    minify: true,
    define,
  });
}

await cp("manifest.json", `${OUT}/manifest.json`);

await rm("oh-my-chess.zip", { force: true });
const zip = Bun.spawn(["zip", "-qr", "oh-my-chess.zip", "dist"], { stdout: "inherit" });
await zip.exited;

console.log(`built -> dist/ (main.js ${(readFileSync(`${OUT}/main.js`).length / 1e6).toFixed(2)} MB)`);
