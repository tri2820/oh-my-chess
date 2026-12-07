# Oh My Chess

Infinite chess puzzles on chess.com. Their board, coach, timer and Hint button stay as they
are. The puzzles come from Lichess's free puzzle database instead of chess.com's.

## Install

1. `bun install && bun run build`
2. Go to `chrome://extensions`, switch on Developer mode, click Load unpacked, pick `dist/`.
3. Open <https://www.chess.com/puzzles/rated> and reload the page.

## What you get

- 45,000 real puzzles, stored in the extension, so they work offline and there are always more.
- Difficulty follows you. You start at 800 and it moves with your results.
- Solve the puzzle, then press Next Puzzle. Nothing moves on until you do.
- A move that mates counts, even when the puzzle's own solution is a different mate.
- The free daily limit is ignored, so it never stops you.

## What to expect

- Free chess.com accounts submit puzzles as unrated. Your rating number on their panel
  therefore does not change. Your real rating is kept in the browser and is what picks the
  next puzzle. To start over, run `localStorage.removeItem("omc.state")` in the console.
- Puzzles that need a pawn promotion are skipped. Their client loses that detail, the board
  gets stuck, so those 1,647 puzzles are left out.
- The coach sentence and the hints are stock lines, not written for the puzzle in front of you.
- The point and theme counters in their panel do not move.

## For developers

`bun test` checks the conversions, `bun run data` rebuilds the puzzle set from the Lichess
dump, `bun run build` writes `dist/`. How the client is driven, and why, is in
[docs/solutions.md](docs/solutions.md).
