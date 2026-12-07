/**
 * Turns a Lichess puzzle into the exact shape chess.com's puzzle client expects
 * from chesscom.puzzles.v1.PuzzleService/GetNextRated.
 *
 * The whole structure below was copied from a real response. Only the fields
 * that describe the puzzle are replaced: everything else (bonuses, stats,
 * projection, coach sentences) is reused verbatim, so the client sees a payload
 * that is valid by construction.
 */

export type Puzzle = [id: string, fen: string, moves: string, rating: number, themes: string];

/** Coach says this before the first move. Real text and audio hash from a capture. */
export const GOAL_SPEECH = [
  {
    locale: "LOCALE_EN_US",
    speech: {
      sentences: [
        {
          sentenceFragments: [
            {
              fragment: "Take a careful look at the board. Do you see a way to win material?",
              audioUrlHash: "594a1a7eb61b6aacfa3caae23acb9f2b9c577c54156f4456189e2dd37f33a846",
            },
          ],
        },
      ],
    },
  },
];

/** Per move hints. Cycled, because inventing a sentence per puzzle is not worth it yet. */
export const HINTS = [
  [
    {
      locale: "LOCALE_EN_US",
      speech: {
        sentences: [
          {
            sentenceFragments: [
              {
                fragment: "You can capture a knight for free.",
                audioUrlHash: "0582c4030b2b61cda9699b460f41412e4180f378e1374818bd1f6f9d38c249ff",
              },
            ],
          },
        ],
      },
    },
  ],
  [
    {
      locale: "LOCALE_EN_US",
      speech: {
        sentences: [
          {
            sentenceFragments: [
              {
                fragment: "Simply taking back works fine here.",
                audioUrlHash: "f8e75e078a31202a4bfc7601cb85de07a098387f5077adcc0ede2129f7435bca",
              },
            ],
          },
        ],
      },
    },
  ],
  [
    {
      locale: "LOCALE_EN_US",
      speech: {
        sentences: [
          {
            sentenceFragments: [
              {
                fragment: "Try again and see what happens when you take my pawn.",
                audioUrlHash: "f5af5f789a17f875b646920f965a04535500f90e1d239b64d51f93b951977924",
              },
            ],
          },
        ],
      },
    },
  ],
];

const GOAL = {
  tacticalGoal: { winMaterial: {}, goalType: "TACTICAL_GOAL_TYPE_WIN_MATERIAL" },
};

const PUZZLE_STATS = {
  averageSolutionDuration: "44s",
  ratings: [{ rating: 1756, ratingType: "RATING_ALGORITHM_STANDARD_RATING" }],
  passedCount: "12378",
  attemptCount: "18758",
};

const POTENTIAL_BONUSES = {
  winBonuses: [{ baseAward: { points: 50 } }],
  retryWinBonuses: [],
  moveBasedLossBonuses: [],
  timeBasedWinBonuses: [],
};

export type Served = {
  idNumber: string;
  solution: string[];
  userIsWhite: boolean;
  puzzleRating: number;
};

const CLASSIFICATIONS = [
  "MOVE_CLASSIFICATION_BLUNDER",
  "MOVE_CLASSIFICATION_GREAT_FIND",
  "MOVE_CLASSIFICATION_BEST",
];

export function squareEnum(square: string) {
  return `SQUARE_${square.toUpperCase()}`;
}

export function idNumberFor(lichessId: string) {
  // Stable, readable, inside the safe integer range, never 0.
  let h = 0;
  for (let i = 0; i < lichessId.length; i++) h = (h * 31 + lichessId.charCodeAt(i)) % 1000000007;
  return String(4_000_000_000 + h);
}

type Replay = {
  sans: string[];
  moves: { from: string; to: string; promotion?: string }[];
  fen: string;
  userIsWhite: boolean;
};

/** chesscom.puzzles.v1 promotion enum, spelled the way their protobuf JSON does. */
const PROMOTION: Record<string, string> = {
  q: "PROMOTION_PIECE_TYPE_QUEEN",
  r: "PROMOTION_PIECE_TYPE_ROOK",
  b: "PROMOTION_PIECE_TYPE_BISHOP",
  n: "PROMOTION_PIECE_TYPE_KNIGHT",
};

/** Replays a Lichess solution on a board, producing SAN plus the move list. */
export function replay(puzzle: Puzzle, chess: ChessLike): Replay {
  const solution = puzzle[2].split(" ").filter(Boolean);
  const fen = puzzle[1];
  const userIsWhite = !fenTurnIsWhite(fen);
  const sans: string[] = [];
  const moves: { from: string; to: string; promotion?: string }[] = [];

  for (const uci of solution) {
    const mv = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4] : undefined,
    });
    sans.push(mv.san);
    moves.push({ from: mv.from, to: mv.to, promotion: uci.length > 4 ? uci[4] : undefined });
  }
  return { sans, moves, fen, userIsWhite };
}

function fenTurnIsWhite(fen: string) {
  return fen.split(" ")[1] === "w";
}

export function buildPgn(fen: string, sans: string[]) {
  const fields = fen.split(" ");
  // The numbering has to start from the side and move number in the FEN, not
  // from "white plays first": puzzles often start with Black on move 37.
  const blackToMove = fields[1] === "b";
  const startMove = Number(fields[5]) || 1;
  const offset = blackToMove ? 1 : 0;

  const parts: string[] = [];
  for (let i = 0; i < sans.length; i++) {
    const ply = i + offset;
    const moveNumber = startMove + Math.floor(ply / 2);
    const prefix = ply % 2 === 0 ? `${moveNumber}.` : `${moveNumber}...`;
    const note = i === 0 ? " { blunder }" : i === 1 ? " { greatFind }" : " { best }";
    parts.push(`${prefix} ${sans[i]}${note}`);
  }
  const fenFull = fen.split(" ").length >= 6 ? fen : `${fen} 0 1`;
  return [
    `[SetUp "1"]`,
    `[FEN "${fenFull}"]`,
    `[PuzzleGoals "WinMaterial"]`,
    `[PuzzleThemes "HangingPiece"]`,
    ``,
    `${parts.join(" ")} *`,
    ``,
  ].join("\n");
}

export type ClientState = { streak: number; bestStreak: number; rating: number };

type ClientMove = {
  move: { from: string; to: string; promotionPieceType?: string };
  moveClassification: string;
  puzzleHintSpeech?: unknown;
};

export function buildNextPuzzle(puzzle: Puzzle, chess: ChessLike, state: ClientState) {
  const r = replay(puzzle, chess);
  const solution = puzzle[2].split(" ").filter(Boolean);

  const moves = r.moves.map((mv, i) => {
    const entry: ClientMove = {
      move: {
        from: squareEnum(mv.from),
        to: squareEnum(mv.to),
        ...(mv.promotion ? { promotionPieceType: PROMOTION[mv.promotion] } : {}),
      },
      moveClassification: CLASSIFICATIONS[Math.min(i, 2)]!,
    };
    // Hints hang off the moves the player has to find, i.e. every second move
    // after the opponent's setup move.
    if (i % 2 === 1) entry.puzzleHintSpeech = HINTS[((i - 1) / 2) % HINTS.length];
    return entry;
  });

  const value = {
    userPuzzle: {
      puzzle: {
        legacyPuzzleId: idNumberFor(puzzle[0]),
        pgn: buildPgn(r.fen, r.sans),
        fen4: r.fen.split(" ").slice(0, 4).join(" "),
        moves,
        userPosition: r.userIsWhite ? "COLOR_WHITE" : "COLOR_BLACK",
        goal: GOAL,
        puzzleGoalSpeech: GOAL_SPEECH,
        themes: [],
      },
      puzzleStats: PUZZLE_STATS,
      userStats: { currentStreak: state.streak, highestStreak: state.bestStreak },
      userPuzzleProjection: { targetSolutionDuration: "35s", relativeDifficulty: "PUZZLE_DIFFICULTY_HARD" },
      potentialBonuses: POTENTIAL_BONUSES,
    },
  };

  return { payload: value, served: { solution, userIsWhite: r.userIsWhite } };
}

/** Minimal board interface, so this file stays testable without a DOM. */
export interface ChessLike {
  move(m: {
    from: string;
    to: string;
    promotion?: string;
  }): { from: string; to: string; san: string };
}

/** Did the played line match the solution? The client submits every ply, and
 * tolerates a line that only holds the player's own moves. */
export function wasPassed(
  expected: string[],
  played: { from: string; to: string; promotion?: string }[],
) {
  // Promotion is left out on purpose: the request spells it as an enum, and the
  // from/to pair is already unambiguous inside one puzzle.
  const norm = (list: string[]) => list.map((uci) => uci.slice(0, 4).toLowerCase());
  const got = norm(played.map((m) => `${m.from}${m.to}`));
  for (const candidate of [norm(expected), norm(expected.slice(1))]) {
    if (got.length === candidate.length && candidate.every((uci, i) => uci === got[i])) return true;
  }
  return false;
}
