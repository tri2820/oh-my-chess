/**
 * Turns the Lichess puzzle dump (CC0) into a compact dataset the extension ships.
 *
 *   zstd -dc data/raw/puzzles.csv.zst | node scripts/build-puzzles.ts
 *
 * CSV columns: PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
 * Moves: the opponent's setup move first, then alternating solution moves. "a7a8q" style promotions.
 */
import { gzipSync } from "node:zlib";

const TARGET = 45_000;
const MIN_POP = 85;
const MAX_RD = 90;
const MIN_PLAYS = 150;
const MIN_RATING = 500;
const MAX_RATING = 2600;

// Deterministic sampling so rebuilds are reproducible.
function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(0x5eed);

type Row = [string, string, string, number, string];

const reservoir: Row[] = [];
let seen = 0;
let lines = 0;

const decoder = new TextDecoder();
const proc = Bun.spawn(["zstd", "-dc", "data/raw/puzzles.csv.zst"], {
  stdout: "pipe",
  stderr: "inherit",
});
const reader = proc.stdout.getReader();
let carry = "";

while (true) {
  const { value, done } = await reader.read();
  if (done) break;
  const chunk = carry + decoder.decode(value, { stream: true });
  const parts = chunk.split("\n");
  carry = parts.pop() ?? "";
  for (const line of parts) eat(line);
}
if (carry) eat(carry);

function eat(line: string) {
  lines++;
  if (lines === 1) return; // header
  // Fields 0..7 never contain commas; OpeningTags (last) may be quoted.
  const f = line.split(",");
  if (f.length < 8) return;
  const rating = +f[3]!;
  if (rating < MIN_RATING || rating > MAX_RATING) return;
  if (+f[5]! < MIN_POP || +f[4]! > MAX_RD || +f[6]! < MIN_PLAYS) return;

  const row: Row = [f[0]!, f[1]!, f[2]!, rating, f[7]!];
  seen++;
  if (reservoir.length < TARGET) reservoir.push(row);
  else {
    const j = Math.floor(rand() * seen);
    if (j < TARGET) reservoir[j] = row;
  }
}

await proc.exited;

reservoir.sort((a, b) => a[3] - b[3]);

const payload = JSON.stringify({ v: 1, puzzles: reservoir });
await Bun.write("data/puzzles.json", payload);
const gz = Bun.gzipSync(payload, { level: 9 });
await Bun.write("data/puzzles.json.gz", gz);

const dist = new Map<number, number>();
for (const r of reservoir) dist.set(Math.floor(r[3] / 200) * 200, (dist.get(Math.floor(r[3] / 200) * 200) ?? 0) + 1);

console.log(`scanned ${lines.toLocaleString()} rows, ${seen.toLocaleString()} candidates, kept ${reservoir.length}`);
console.log(`json ${(payload.length / 1e6).toFixed(2)} MB -> gzip ${(gz.length / 1e6).toFixed(2)} MB`);
console.log("rating buckets:", [...dist.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(" "));
