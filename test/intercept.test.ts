/**
 * Loads src/main.ts with a fake page around it, then talks to it exactly the
 * way chess.com's client does: one GetNextRated, one SubmitRatedSolution.
 *
 *   bun test
 */
import { expect, test } from "bun:test";

const messages: ((event: { data: unknown }) => void)[] = [];
const storage = new Map<string, string>();

(globalThis as unknown as Record<string, unknown>).window = {
  addEventListener: (type: string, fn: (event: { data: unknown }) => void) => {
    if (type === "message") messages.push(fn);
  },
  fetch: () => Promise.reject(new Error("the real network must not be used")),
};
(globalThis as unknown as Record<string, unknown>).localStorage = {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => storage.set(k, v),
};

const page = (globalThis as unknown as { window: typeof fetch & { fetch: typeof fetch } }).window as unknown as {
  fetch: (url: string, init?: { body?: string; method?: string }) => Promise<Response>;
};

await import("../src/main.ts");

const dataset = await Bun.file("data/puzzles.json").text();
messages.forEach((fn) => fn({ data: { __omc: "puzzles", json: dataset } }));

const call = async (method: string, body: unknown = {}) => {
  const res = await page.fetch(
    `https://api.chess.com/rpc/chesscom.puzzles.v1.PuzzleService/${method}`,
    { method: "POST", body: JSON.stringify(body) },
  );
  return res.json();
};

test("GetNextRated returns a puzzle the client can draw", async () => {
  const body = (await call("GetNextRated")) as {
    userPuzzle: {
      puzzle: {
        legacyPuzzleId: string;
        fen4: string;
        pgn: string;
        moves: { move: { from: string; to: string } }[];
        userPosition: string;
        goal: { tacticalGoal: { goalType: string } };
        puzzleGoalSpeech: unknown[];
      };
    };
  };

  const view = body.userPuzzle.puzzle;
  expect(Number(view.legacyPuzzleId)).toBeGreaterThan(0);
  expect(view.fen4.split(" ").length).toBe(4);
  expect(view.pgn).toContain("[FEN ");
  expect(view.moves.length % 2).toBe(0);
  expect(["COLOR_WHITE", "COLOR_BLACK"]).toContain(view.userPosition);
  expect(view.goal.tacticalGoal.goalType).toBe("TACTICAL_GOAL_TYPE_WIN_MATERIAL");
  expect(view.puzzleGoalSpeech.length).toBe(1);
});

test("solving what we served passes, and moves our rating", async () => {
  const first = (await call("GetNextRated")) as {
    userPuzzle: { puzzle: { legacyPuzzleId: string; moves: { move: { from: string; to: string } }[] } };
  };
  const view = first.userPuzzle.puzzle;

  const played = view.moves.map(({ move }) => ({ from: move.from, to: move.to }));
  const result = (await call("SubmitRatedSolution", {
    legacyPuzzleId: view.legacyPuzzleId,
    moves: played,
  })) as {
    userStats: { rating: number; currentStreak: number; highestStreak: number };
    userRatings: { ratingType: string; rating: number; ratingChange: number }[];
    puzzlePath: { xpCollected: number };
    score: number;
  };

  expect(result.userStats.currentStreak).toBe(1);
  expect(result.userStats.rating).toBe(800 + result.userRatings[0]!.ratingChange);
  expect(result.userRatings[0]!.ratingType).toBe("RATING_ALGORITHM_STANDARD_RATING");
  expect(result.puzzlePath.xpCollected).toBe(0);
  expect(result.score).toBe(100);
  expect(storage.get("omc.state")).toContain('"rating":');
});

test("a different line fails without crashing", async () => {
  const first = (await call("GetNextRated")) as {
    userPuzzle: { puzzle: { legacyPuzzleId: string; moves: { move: { from: string; to: string } }[] } };
  };
  const view = first.userPuzzle.puzzle;
  const result = (await call("SubmitRatedSolution", {
    legacyPuzzleId: view.legacyPuzzleId,
    moves: [{ from: "SQUARE_A2", to: "SQUARE_A3" }],
  })) as { userStats: { currentStreak: number; rating: number }; score: number };

  expect(result.userStats.currentStreak).toBe(0);
  expect(result.score).toBe(0);
  expect(typeof result.userStats.rating).toBe("number");
});
