/**
 * Runs in the page itself (world: MAIN) on chess.com/puzzles*.
 *
 * chess.com's puzzle client keeps doing all the work: it draws the board, runs
 * the coach, its timer, its Hint button, its rating. We only swap the data
 * source, by answering the three RPCs it makes for itself.
 *
 * The puzzle dataset is inlined as gzipped base64 by the build, so this script
 * needs no extension API and no network: it works in any world.
 */
import { Chess } from "chess.js";
import { buildNextPuzzle, wasPassed, type Puzzle } from "./convert";
import { encodeMove } from "./tcn";
import DATASET from "../data/dataset.b64.js";

type Store = {
  rating: number;
  best: number;
  streak: number;
  bestStreak: number;
  solved: number;
  attempted: number;
  seen: string[];
};

const KEY = "omc.state";
const DEFAULTS: Store = {
  rating: 800,
  best: 800,
  streak: 0,
  bestStreak: 0,
  solved: 0,
  attempted: 0,
  seen: [],
};

const log = (...args: unknown[]) => console.log("%c[omc]", "color:#81b64c;font-weight:bold", ...args);

/* ------------------------------------------------------------------ *
 * rating + history, kept on chess.com's own origin
 * ------------------------------------------------------------------ */

function load(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Store>) };
  } catch {
    return { ...DEFAULTS };
  }
}

let store = load();

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    /* private mode, whatever */
  }
}

function eloDelta(puzzleRating: number, score: number) {
  const expected = 1 / (1 + Math.pow(10, (puzzleRating - store.rating) / 400));
  const d = Math.round(32 * (score - expected));
  return d === 0 ? (score > 0 ? 1 : -1) : d;
}

/* ------------------------------------------------------------------ *
 * their free tier gate
 *
 * The page carries window.chesscom.puzzles.reachedLimits, and the puzzle state
 * machine starts in "reachedLimit" when reachedLimits.rated is true, which is
 * what bounces /puzzles/rated to the hub. The value is set by an inline script
 * that runs after this one, so we intercept the property assignment itself.
 * ------------------------------------------------------------------ */

const LIMIT_KEYS = ["rated", "rush", "learning", "battle", "daily"];

function clearLimits(value: unknown) {
  if (!value || typeof value !== "object") return value;
  const limits = value as Record<string, unknown>;
  for (const key of LIMIT_KEYS) if (key in limits) limits[key] = false;
  return limits;
}

function installLimitPatch() {
  const host = globalThis as unknown as Record<string, unknown>;
  const existing = (host.chesscom as Record<string, unknown> | undefined) ?? {};
  let puzzles = existing.puzzles as Record<string, unknown> | undefined;

  Object.defineProperty(existing, "puzzles", {
    configurable: true,
    enumerable: true,
    get: () => puzzles,
    set: (value: Record<string, unknown>) => {
      puzzles = value;
      if (!value || typeof value !== "object") return;
      let limits = clearLimits(value.reachedLimits);
      Object.defineProperty(value, "reachedLimits", {
        configurable: true,
        enumerable: true,
        get: () => limits,
        set: (next) => {
          limits = clearLimits(next);
          log("cleared daily limits", JSON.stringify(limits));
        },
      });
    },
  });

  host.chesscom = existing;
}

installLimitPatch();

/* ------------------------------------------------------------------ *
 * the dataset, unpacked on first use so page load stays fast
 * ------------------------------------------------------------------ */

let puzzles: Puzzle[] | null = null;
/** Puzzles we can serve: no promotions, because their move list drops that flag. */
let playable: Puzzle[] = [];
let unpacking: Promise<void> | null = null;

function unpack() {
  unpacking ??= (async () => {
    const binary = atob(DATASET);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    const text = await new Response(stream).text();
    puzzles = (JSON.parse(text) as { puzzles: Puzzle[] }).puzzles;
    playable = puzzles.filter((p) => !p[2].split(" ").some((uci) => uci.length > 4));
    log(`${puzzles.length} puzzles loaded, ${playable.length} playable (promotions skipped)`);
  })();
  return unpacking;
}

const served = new Map<string, { solution: string[]; rating: number; rated: boolean }>();

type ServedInfo = { id: string; lichessId: string; solution: string[]; rating: number; fen: string };

/** Visible from the console and from tooling: what was served, newest last. */
const history: ServedInfo[] = [];

/** Debug: force the next served puzzle, optionally patching its payload. */
let forced: { lichessId: string; patch?: (payload: any) => void } | null = null;

(globalThis as Record<string, unknown>).__omc = {
  last: () => history[history.length - 1] ?? null,
  history: () => history,
  state: () => store,
  force: (lichessId: string, patch?: (payload: any) => void) => {
    forced = { lichessId, patch };
    log("forcing next puzzle", lichessId);
  },
};

/* ------------------------------------------------------------------ *
 * picking the next puzzle
 * ------------------------------------------------------------------ */

function pick(): Puzzle | null {
  if (!playable.length) return null;
  const seen = new Set(store.seen);
  let window = 150;
  let pool: Puzzle[] = [];
  while (pool.length < 6 && window < 1600) {
    pool = playable.filter((p) => !seen.has(p[0]) && Math.abs(p[3] - store.rating) <= window);
    window += 200;
  }
  if (!pool.length) {
    store.seen = [];
    pool = playable.filter((p) => Math.abs(p[3] - store.rating) <= 400);
  }
  if (!pool.length) pool = playable;
  return pool[Math.floor(Math.random() * pool.length)] ?? null;
}

function remember(id: string) {
  store.seen.push(id);
  if (store.seen.length > 6000) store.seen = store.seen.slice(-6000);
  save();
}

/**
 * chess.com accepts exactly one move per step. The one extra case we can add is the
 * rule Lichess itself uses: any move that delivers mate counts. We teach their client
 * that by wrapping getTCN, which is what their checker reads.
 */
type Acceptance = { ply: number; stored: string; alternatives: Set<string> };
let acceptance: Acceptance | null = null;
/** fen4 as served, and the same position after the opponent's first move. */
let servedFen = "";
let startFen = "";
let acceptedLogged = "";
const HOOKED = Symbol.for("omc.acceptance");

function planAcceptance(puzzle: Puzzle): Acceptance | null {
  const moves = puzzle[2].split(" ");
  const ply = moves.length - 1;
  const storedMove = moves[ply];
  if (!storedMove || ply % 2 === 0) return null;

  const board = new Chess(puzzle[1]);
  for (let i = 0; i < ply; i++) {
    const uci = moves[i]!;
    board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  }

  const stored = encodeMove(storedMove.slice(0, 2), storedMove.slice(2, 4));
  const alternatives = new Set<string>();

  // Mate only needs move generation: play the move, then ask whether the side to
  // move is in check with no legal reply.
  for (const candidate of board.moves({ verbose: true })) {
    if (candidate.promotion) continue;
    if (`${candidate.from}${candidate.to}` === storedMove.slice(0, 4)) continue;
    const probe = new Chess(board.fen());
    probe.move({ from: candidate.from, to: candidate.to });
    if (probe.isCheckmate()) alternatives.add(encodeMove(candidate.from, candidate.to));
  }

  return { ply, stored, alternatives };
}

function installAcceptanceHook() {
  if (typeof document === "undefined") return;
  const started = Date.now();
  const tick = () => {
    const board = document.querySelector("#board-primary") as { game?: Record<string, unknown> } | null;
    const game = board?.game as (Record<string | symbol, unknown> & { getTCN?: () => string }) | undefined;
    if (game && typeof game.getTCN === "function") {
      if (!game[HOOKED]) {
        const original = game.getTCN.bind(game);
        game.getTCN = () => {
          const tcn = original();
          const plan = acceptance;
          if (!plan) return tcn;
          const played = tcn.slice(-2);
          if (tcn.length / 2 - 1 !== plan.ply) return tcn;
          if (played === plan.stored || !plan.alternatives.has(played)) return tcn;
          if (acceptedLogged !== `${plan.ply}:${played}`) {
            acceptedLogged = `${plan.ply}:${played}`;
            log("accepting alternative mate", played, "as", plan.stored);
          }
          return tcn.slice(0, -2) + plan.stored;
        };
        game[HOOKED] = true;
        log("acceptance hook installed");
      }
      return;
    }
    if (Date.now() - started < 20000) setTimeout(tick, 100);
  };
  tick();
}

function serveNext() {
  const wanted = forced ? puzzles?.find((p) => p[0] === forced!.lichessId) : undefined;
  const patch = forced?.patch;
  forced = null;

  const puzzle = wanted ?? pick();
  if (!puzzle) return null;

  remember(puzzle[0]);
  servedFen = puzzle[1];
  startFen = positionAfterSetup(puzzle);
  acceptance = planAcceptance(puzzle);
  installAcceptanceHook();
  const { payload, served: info } = buildNextPuzzle(puzzle, new Chess(puzzle[1]) as never, {
    streak: store.streak,
    bestStreak: store.bestStreak,
    rating: store.rating,
  });
  if (patch) patch(payload);

  const id = String(payload.userPuzzle.puzzle.legacyPuzzleId);
  served.set(id, { solution: info.solution, rating: puzzle[3], rated: false });
  history.push({ id, lichessId: puzzle[0], solution: info.solution, rating: puzzle[3], fen: puzzle[1] });
  if (history.length > 20) history.shift();
  log(`puzzle ${puzzle[0]} rated ${puzzle[3]} (you ${store.rating}) ${info.solution.join(" ")}`);
  if (acceptance?.alternatives.size) {
    log(`also accepting ${acceptance.alternatives.size} other mating move(s)`);
  }
  return payload;
}

/* ------------------------------------------------------------------ *
 * answering the submit so their UI advances
 * ------------------------------------------------------------------ */

const PROMOTIONS: Record<string, string> = {
  PROMOTION_QUEEN: "q",
  PROMOTION_ROOK: "r",
  PROMOTION_BISHOP: "b",
  PROMOTION_KNIGHT: "n",
};

function tidy(square: unknown) {
  return String(square ?? "")
    .replace("SQUARE_", "")
    .toLowerCase();
}

function submitResult(request: Record<string, unknown>) {
  const id = String(request.legacyPuzzleId ?? "");
  const record = served.get(id);
  log("submit", id, "moves", ((request.moves as unknown[]) ?? []).length, "known", served.has(id), JSON.stringify(request).slice(0, 240));

  const played = ((request.moves as Record<string, unknown>[]) ?? []).map((m) => ({
    from: tidy(m.from),
    to: tidy(m.to),
    promotion: m.promotion ? (PROMOTIONS[String(m.promotion)] ?? String(m.promotion)) : undefined,
  }));

  const passed = record ? wasPassed(record.solution, played) : true;
  let delta = 0;

  if (record && !record.rated) {
    record.rated = true;
    delta = eloDelta(record.rating, passed ? 1 : 0);
    store.rating = Math.max(400, Math.min(3200, store.rating + delta));
    store.best = Math.max(store.best, store.rating);
    store.attempted++;
    if (passed) {
      store.solved++;
      store.streak++;
      store.bestStreak = Math.max(store.bestStreak, store.streak);
    } else {
      store.streak = 0;
    }
    save();
    log(`${passed ? "solved" : "failed"} ${id} -> ${store.rating} (${delta > 0 ? "+" : ""}${delta})`);
  }

  return {
    passed,
    known: !!record,
    response: {
    userStats: {
      currentStreak: store.streak,
      highestStreak: store.bestStreak,
      isNewHighestStreak: false,
      lastPositiveStreak: store.streak,
      rating: store.rating,
      highestRating: store.best,
      initialRating: DEFAULTS.rating,
      percentCorrect: store.attempted ? store.solved / store.attempted : 0,
      todayAttempted: 1,
      totalAttempted: store.attempted,
    },
    userRatings: [
      { ratingType: "RATING_ALGORITHM_STANDARD_RATING", rating: store.rating, ratingChange: delta },
    ],
    puzzlePath: { xpCollected: 0, stats: {}, earnedBonuses: {} },
    score: passed ? 100 : 0,
    },
  };
}

/* ------------------------------------------------------------------ *
 * their Analysis button
 *
 * It hands the analysis board `initialFen`, which is the position before the
 * opponent's first move, so the board opens one ply behind the puzzle you are
 * looking at. We rewrite the fen in that url to the position the puzzle starts
 * from, which is what the button means.
 * ------------------------------------------------------------------ */

function positionAfterSetup(puzzle: Puzzle) {
  const board = new Chess(puzzle[1]);
  const first = puzzle[2].split(" ")[0];
  if (!first) return puzzle[1];
  try {
    board.move({ from: first.slice(0, 2), to: first.slice(2, 4), promotion: first[4] });
  } catch {
    return puzzle[1];
  }
  return board.fen();
}

function fixAnalysisUrl(url: string) {
  if (!startFen || !servedFen || !url.includes("/analysis")) return url;
  try {
    const parsed = new URL(url, location.href);
    const fen = parsed.searchParams.get("fen");
    if (!fen) return url;
    const key = (f: string) => f.split(" ").slice(0, 2).join(" ");
    if (key(fen) !== key(servedFen)) return url;
    parsed.searchParams.set("fen", startFen);
    log("analysis url moved to the puzzle start");
    return parsed.toString();
  } catch {
    return url;
  }
}

const originalOpen = window.open;
window.open = function patchedOpen(url?: string | URL, ...rest: unknown[]) {
  return (originalOpen as (...args: unknown[]) => Window | null).call(
    window,
    typeof url === "string" ? fixAnalysisUrl(url) : url,
    ...rest,
  );
} as typeof window.open;

// They open analysis by building a form and posting it, not by opening a url.
if (typeof HTMLFormElement !== "undefined") {
  const originalSubmit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function patchedSubmit() {
    try {
      if (this.action.includes("/analysis")) this.action = fixAnalysisUrl(this.action);
    } catch {
      /* leave it alone */
    }
    return originalSubmit.call(this);
  };
}

if (typeof document !== "undefined") {
  document.addEventListener(
    "click",
    (event) => {
      const anchor = (event.target as Element | null)?.closest?.("a[href*='/analysis']");
      if (anchor instanceof HTMLAnchorElement) anchor.href = fixAnalysisUrl(anchor.href);
    },
    true,
  );
}

/* ------------------------------------------------------------------ *
 * the fetch intercept
 * ------------------------------------------------------------------ */

const originalFetch = window.fetch;

async function parseBody(input: RequestInfo | URL, init?: RequestInit) {
  try {
    const raw =
      typeof init?.body === "string"
        ? init.body
        : input instanceof Request
          ? await input.clone().text()
          : null;
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function answer(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

window.fetch = function patchedFetch(input: RequestInfo | URL, init?: RequestInit) {
  const url =
    typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
  if (/PuzzleService|punish/i.test(url)) log("rpc", url.split("/").pop());

  const pass = () => originalFetch.call(window, input as RequestInfo, init);

  if (url.includes("/GetNextRated")) {
    return unpack()
      .then(() => {
        const body = serveNext();
        return body ? answer(body) : pass();
      })
      .catch((err) => {
        console.error("[omc] could not serve a puzzle", err);
        return pass();
      });
  }

  if (url.includes("/SubmitRatedSolution") || url.includes("/SubmitUnratedSolution")) {
    const rated = url.includes("/SubmitRatedSolution");
    return parseBody(input, init).then((request) => {
      const result = submitResult(request ?? {});
      return answer(rated ? result.response : {});
    });
  }

  // Wrong-move coach feedback. Their server has no idea about our puzzles, so
  // hand back an empty but well formed answer.
  if (/punish/i.test(url)) {
    return Promise.resolve(
      answer({ punishMove: { speech: { sentences: [] }, showMoves: "", evaluation: { variation: [] } } }),
    );
  }

  return pass();
} as unknown as typeof fetch;

log("ready");
