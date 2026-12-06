/**
 * Checks the conversion against real puzzles: the payload has to be internally
 * consistent, because chess.com's client drives its board from `pgn` while it
 * validates moves against `moves`. If those disagree, puzzles break.
 *
 *   bun test
 */
import { Chess } from "chess.js";
import { expect, test } from "bun:test";
import { buildNextPuzzle, buildPgn, replay, wasPassed, type Puzzle } from "../src/convert";

const data = (await Bun.file("data/puzzles.json").json()) as { puzzles: Puzzle[] };

const square = (s: string) => s.replace("SQUARE_", "").toLowerCase();

test("pgn replays to the same position as the move list", () => {
  const sample = data.puzzles.filter((_, i) => i % 149 === 0).slice(0, 300);
  expect(sample.length).toBeGreaterThan(200);

  for (const puzzle of sample) {
    const { payload } = buildNextPuzzle(puzzle, new Chess(puzzle[1]) as never, {
      streak: 0,
      bestStreak: 0,
      rating: 800,
    });
    const view = payload.userPuzzle.puzzle;

    // The board starts from fen4, both sides play the same moves.
    const fromFen4 = new Chess(`${view.fen4} 0 1`);
    const fromPgn = new Chess();
    fromPgn.loadPgn(view.pgn);

    expect(fromPgn.history().length).toBe(view.moves.length);
    fromPgn.history({ verbose: true }).forEach((mv, i) => {
      const pgnMove = mv as unknown as { from: string; to: string };
      const listed = view.moves[i]!.move;
      expect(square(listed.from)).toBe(pgnMove.from);
      expect(square(listed.to)).toBe(pgnMove.to);
    });
    expect(fromFen4.fen()).toBe(new Chess(view.fen4).fen());

    // The player is the side that is *not* to move in the starting position.
    const playerIsWhite = view.userPosition === "COLOR_WHITE";
    expect(playerIsWhite).toBe(puzzle[1].split(" ")[1] === "b");

    // The opponent's setup move is first, then the player moves.
    for (const [i, m] of view.moves.entries()) {
      expect(square(m.move.from)).toBe(puzzle[2].split(" ")[i]!.slice(0, 2));
    }
  }
});

test("a solved line counts as a pass, a different line does not", () => {
  const puzzle = data.puzzles[0]!;
  const r = replay(puzzle, new Chess(puzzle[1]) as never);
  const played = r.moves;
  expect(wasPassed(puzzle[2].split(" "), played)).toBe(true);
  expect(wasPassed(puzzle[2].split(" "), played.slice(0, -1))).toBe(false);
});

test("buildPgn numbers plies like chess.com does", () => {
  const pgn = buildPgn("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -", [
    "e4",
    "e5",
    "Nf3",
    "Nc6",
  ]);
  expect(pgn).toContain("1. e4 { blunder } 1... e5 { greatFind } 2. Nf3 { best } 2... Nc6 { best } *");
});
