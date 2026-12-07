# Oh My Chess

Extra puzzles on chess.com. Same page, same board, same coach. The puzzles come from
Lichess, so the set never runs out and the daily limit never stops you.

## Install

1. Open `chrome://extensions` and turn on Developer mode.
2. Click **Load unpacked** and pick the `dist` folder inside this one.
3. Open <https://www.chess.com/puzzles/rated>.

## Use it

Solve the puzzle, then press Next Puzzle. You start at a rating of 800 and it follows your
results. A move that mates counts, even when the puzzle's own answer was a different mate.

## Before you start

- Chess.com treats these as practice, so the rating number on their panel does not change.
- Puzzles where a pawn promotes are skipped for now: the promotion gets lost on the way to
  their board, the puzzle freezes.
- The coach line and the hints are generic, not written for the puzzle in front of you.

## Build from source

`bun install && bun run build` writes `dist/`. Internals are in
[docs/solutions.md](docs/solutions.md).
