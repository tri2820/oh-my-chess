# Oh My Chess

Infinite puzzles on chess.com's own puzzle page. The board, the coach bubble, the
timer, the Hint button and the solve animation are all chess.com's. Only the puzzles
are ours, from the Lichess puzzle dump (CC0).

```
chess.com puzzle client            src/main.ts (world: MAIN)
      │                                    │
      │ POST …/PuzzleService/GetNextRated ─────▶ a Lichess puzzle
      │ POST …/SubmitRatedSolution  ────────▶ (never: free accounts submit unrated)
      │ POST …/SubmitUnratedSolution ───────▶ our result (you click Next Puzzle)
      │ POST …/PunishMove ─────────────────▶ an empty coach line
```

Nothing else is touched, so their UI cannot disagree with itself: it draws the board
from `pgn`, validates moves against `moves`, and both come from the same Lichess
solution. Their own engine confirmed our moves and printed "Solved".

## Install

1. `bun install && bun run build`
2. `chrome://extensions`, Developer mode, "Load unpacked", pick `dist/`.
3. Open <https://www.chess.com/puzzles/rated> and reload.
4. Console: `[omc] 45000 puzzles loaded`, then `[omc] puzzle <id> rated <n>` per puzzle.

The dataset is inlined into `main.js` as gzipped base64, so the extension needs no
extension API, no web accessible resource and no network at runtime. That is why it
is 2.9 MB.

## What is ours and what is theirs

| Ours | Theirs |
| --- | --- |
| which puzzle comes next, near your rating | the whole UI |
| the puzzle rating we track in `localStorage["omc.state"]` | move validation, board, coach, sounds |
| nothing else: you press their Next Puzzle button | the hints themselves (text is stock) |

Free chess.com accounts submit **unrated** solutions (`Y$(){return Vt() && !isGuest}`,
where `Vt()` is membership), so their rating widget does not move. Our own rating
still adapts difficulty, and it is what `[omc] puzzle ... (you N)` reports. Reset it
with `localStorage.removeItem("omc.state")`.

## Layout

```
src/main.ts        fetch patch, puzzle picker, our Elo, auto advance
src/convert.ts     Lichess puzzle -> chesscom.puzzles.v1.PuzzleView JSON + SubmitResult
data/puzzles.json.gz   45k puzzles, built from the Lichess dump
test/convert.test.ts   pgn and move list must agree, 300 puzzles
test/intercept.test.ts a fake page drives GetNextRated + SubmitRatedSolution
```

## Rebuilding the dataset

```
bun run data     # streams data/raw/puzzles.csv.zst, keeps 45k well liked puzzles
bun test
bun run build
```

Once:
```
curl -L https://database.lichess.org/lichess_db_puzzle.csv.zst -o data/raw/puzzles.csv.zst
```

## Accepted solutions

Their client accepts one move per step. We patch it to also accept any move that mates,
which is the rule Lichess itself uses: `planAcceptance()` finds those moves with plain move
generation, and a wrapper around their board's `getTCN` makes their checker see the stored
code. A different non-mating winning move is still called wrong. Details, evidence and
limits: [docs/solutions.md](docs/solutions.md).

## When it breaks

Their bundle at `/r2/client-packages/puzzles/<version>/puzzles.js` is the ground truth.
A HAR of `chess.com/puzzles/rated` shows the payload shape.

| Symptom | Likely cause |
| --- | --- |
| `invalid enum value` in the console | they renamed an enum (`SQUARE_A4`, `MOVE_CLASSIFICATION_BEST`, …) |
| puzzle shows but coach bubble is empty | `puzzleGoalSpeech` shape changed |
| solved puzzle never advances | expected: press their Next Puzzle button |
| `[omc] submit … known false` | the request body is no longer readable JSON |
| real chess.com puzzles appear | the intercept threw; check the `[omc] could not serve a puzzle` line |
