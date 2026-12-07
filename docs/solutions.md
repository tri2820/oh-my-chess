# One accepted move per step

Why a move that wins gets marked wrong, what each site actually accepts, and what can be
done about it.

## The short version

| | stored solutions per puzzle | alternative mate accepted natively | how ambiguity is handled |
| --- | --- | --- | --- |
| chess.com | one | **no** | puzzle reported, then removed from rotation |
| lichess | one | **yes**, any immediate mate | tablebase verification plus auto-report |

Our extension feeds Lichess puzzles into chess.com's client, so without a patch we inherit
the stricter rule. Neither the payload nor the pgn can express a second acceptable move,
but the client can be taught, and it now is: see "The patch we ship" below.

## chess.com

### The payload holds one move per step

`PuzzleView.moves[]` is a flat, ordered list, one entry per ply, and each entry holds one
move:

```json
"moves": [
  { "move": { "from": "SQUARE_C1", "to": "SQUARE_F4" }, "moveClassification": "MOVE_CLASSIFICATION_BLUNDER" },
  { "move": { "from": "SQUARE_E2", "to": "SQUARE_H2" }, "moveClassification": "MOVE_CLASSIFICATION_GREAT_FIND" }
]
```

The next entry assumes the position after the previous one, so a step cannot carry a choice
between moves.

### The check is string equality

From their bundle (`/r2/client-packages/puzzles/<version>/puzzles.js`):

```js
get movesArray(){ return this.moveList.match(/.{2}/g) ?? [] }   // solution cut into 2-char codes
function sLe(){ let {game:e} = aR(), t = e.getTCN(); return t.substring(t.length - 2) }  // your last move
function aLe(e){ return e.movesArray[g4()] }                                            // expected code at this ply
function T4(){ return sLe() === aLe(R1().currentPuzzle) }                               // the whole decision
```

`T4()` is the only thing that separates `MoveCorrect` from `MoveIncorrect` for a solve. Both
sides of the comparison are a single 2-character move code. There is no set, no list, and no
"or", so four acceptable mates cannot be represented, let alone read.

`pgn` is not part of the decision. It only draws the board.

### Evidence, same puzzle, same session

Puzzle `ycCo0` in our dataset: stored line ends `e2h2` (Rh2#), and `g3g2` (Qg2#) is also
mate.

| played | what it is | result |
| --- | --- | --- |
| `e2h2` | the stored move | Solved |
| `g3g2` | the other mate | Incorrect |

Separately, rewriting the payload's `pgn` main line to `Qg2#` and leaving `moves[]` as
`Rh2#` still produced Incorrect for `Qg2#`, which rules out the pgn as the judge.

Reproduce with the debug handles in the page console:

```js
__omc.history()                    // last 20 served puzzles: fen, solution, rating
__omc.force("ycCo0")               // serve this puzzle next
__omc.force("ycCo0", (payload) => { payload.userPuzzle.puzzle.pgn = "…1. Bf4 Qg2# *\n" })
```

### Their product answer is curation

Puzzle #1188528 was reported by a user because `Kg7` also wins. Staff confirmed it wins at
higher depth, and the outcome was removal from rotation:
<https://www.chess.com/forum/view/more-puzzles/puzzle-with-multiple-solutions>

They do not accept the second move, they delete the puzzle.

## lichess

The dump has one solution line per puzzle too (CSV column `Moves`), but their client has an
extra rule: any move that delivers immediate mate counts as solved, even when it is not the
stored move.

- "1 Qxf7+ Kh8, and then Qe8# or Qf8#. They're both correct and it does allow both":
  <https://lichess.org/forum/general-chess-discussion/puzzle-with-two-solutions>
- "Bf1, Bh1, Bh3 are all mates in 2 but only mates in one are accepted":
  <https://lichess.org/forum/lichess-feedback/multiple-solutions-to-a-puzzle-2>

Everything that is not an immediate mate is curated:

- <https://github.com/niklasf/lichess-puzzle-tb-check> verifies, per puzzle, that every move
  the player must find is the unique winning move, or the unique drawing move for `equality`
  puzzles, with a DTM check for `mateInX`.
- <https://github.com/lichess-org/lila/pull/16293> auto-reports a puzzle when a user's engine
  finds another good move.

## What this means for us

- 667 of our 45,000 puzzles have an alternative mate, found by replaying the rules, not by
  engine evaluation. They are correct on Lichess and wrong on chess.com.
- Alternative winning moves that are not mates are a much larger class, and undetectable
  without an engine.
- Data cannot fix either case. Two options remain:
  1. Curate the dataset offline with Stockfish, dropping puzzles where a second move keeps
     the win. This is the same policy chess.com applies, just automated.
  2. Replace chess.com's judge with our own, which means owning the board and validation,
     and their page becomes chrome only.
- What we ship today is the Lichess mate rule, patched in at runtime (below). Everything
  else still falls back to their single accepted line: a different winning move that is not
  mate shows "Incorrect".

## The patch we ship

`src/main.ts` teaches their client the one rule Lichess has and chess.com lacks: any move
that mates immediately is accepted.

1. When a puzzle is served, `planAcceptance()` replays the line, takes the last step (the
   player's final move), and enumerates every legal move that ends in mate. Mate needs no
   engine: play the move, then check that the side to move is in check with no legal reply.
2. Each of those moves is encoded into their 2-character TCN code with `src/tcn.ts`.
3. `installAcceptanceHook()` wraps `getTCN` on their board object
   (`document.querySelector("#board-primary").game`). Their checker reads the last two
   characters of `getTCN()` and compares them to the stored code for that step, so when the
   played code is one of our accepted alternatives the wrapper reports the stored code
   instead. Their own client then emits `MoveCorrect` and the solve flow continues normally.

Verified on `ycCo0` in one session:

| played | what it is | result |
| --- | --- | --- |
| `b7b6` | legal but not a solution | Incorrect |
| `e2h2` | stored move, Rh2# | Solved |
| `g3g2` | other mate, Qg2# | Solved, "accepting alternative mate wo as mp" |

Limits, on purpose:

- Only the final step of the line, so the client never expects a reply that cannot exist.
- Promotions are skipped, because their promotion codes use a different part of the
  alphabet.
- Only mates. A different non-mate winning move is still called wrong, exactly like Lichess.
- The board still shows the move you played; only their internal line is rewritten.

## The Analysis button

Their analysis button builds a form with `action="/analysis?fen=<initialFen>&flip=false"` and
submits it. `initialFen` is the position before the opponent's first move, so the analysis
board opens one ply behind the puzzle and shows the wrong side to move.

`main.ts` keeps both fens: the one served (`fen4`) and the same position after the opponent's
setup move. It patches `HTMLFormElement.prototype.submit`, and when the form action points at
`/analysis` with the served fen, it swaps in the post-setup fen. Verified on `fUAMR`: the
button used to open `… b - -` (Black to move, one ply early) and now opens `… w - -`, the
position on the puzzle board.

## Promotions

The move message needs `promotionPieceType`, spelled with their full enum names:

```json
{ "from": "SQUARE_B2", "to": "SQUARE_B1", "promotionPieceType": "PROMOTION_PIECE_TYPE_QUEEN" }
```

`QUEEN` alone is silently dropped by their decoder, which left the pawn move illegal and froze
the board: no setup move, no turn, every move became a premove. All four names were checked on
a live board (`cf7eL` queen, `cBHsc` rook, `z4fBv` bishop, `t2ndi` knight).

`wasPassed()` compares only the from and to squares, because their submit request spells the
promotion as an enum too and the squares are unambiguous inside one puzzle.
