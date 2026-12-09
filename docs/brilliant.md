# What chess.com's engine calls a brilliant move

Read from their compiled explanation engine, not from their help pages. This is
what is established, what is still unknown, and how to reproduce the analysis.

## The artifact

The browser downloads two files from the CDN, and both are world readable:

```
https://www.chess.com/r2/assets-chess-engine/explanation-engine/1.130.508/default/explanation-engine.js
https://www.chess.com/r2/assets-chess-engine/explanation-engine/1.130.508/default/explanation-engine.wasm
```

| file | bytes | sha256 |
| --- | --- | --- |
| `explanation-engine.js` | 115,924 | `bccb40a6…47f9f51f` |
| `explanation-engine.wasm` | 27,170,763 | `7795807431…4c69749` |

The wasm is C++ compiled with Emscripten, with no name section, no DWARF, and
the whole code built with Asyncify. The JS glue is only the loader. The module
still exports the C API it was built around, and the data section keeps the C++
RTTI strings, which is how the feature code can be found at all.

Exports worth knowing:

```
CEE_Init, CEE_Play, CEE_NewFeature, CEE_Run, CEE_Stop, CEE_Join,
CEE_AddArtifact, CEE_GetLastError, uci_command
```

## The brilliant feature

Brilliant is not part of the move classifier's score. It is a named feature
with its own request and response:

```
TEP::api::BrilliantMovesFeature::run_impl(MessageStream &)
  over chesscom.explanation_engine.v1alpha.InternalFeatureBrilliantMovesRequest
   and chesscom.explanation_engine.v1alpha.InternalFeatureBrilliantMovesResponse
  with RequiredSearches::NO_SEARCHES
```

The response is a list of `BrilliantMove` messages:

```
BrilliantMove {
  move_uci
  fen_before
  type: BrilliantMoveType
}
```

The only types in the binary are:

```
BRILLIANT_MOVE_TYPE_UNSPECIFIED
BRILLIANT_MOVE_TYPE_KNIGHT_SACRIFICE
BRILLIANT_MOVE_TYPE_BISHOP_SACRIFICE
BRILLIANT_MOVE_TYPE_ROOK_SACRIFICE
BRILLIANT_MOVE_TYPE_QUEEN_SACRIFICE
BRILLIANT_MOVE_TYPE_UNDERPROMOTION
```

So their vocabulary has no pawn sacrifice type and no centipawn threshold. A
move is brilliant by being one of those piece sacrifices (or an underpromotion)
under whatever additional conditions the feature applies.

The feature does not run its own search (`NO_SEARCHES`). Sacrifice detection
is search based elsewhere: the binary contains
`TEP::node_lib::is_sacrifice_of_not_moved(const Node &, Square, bool)` and
`evaluate_sacrifice_acceptance`, plus the analysis tags

```
ANALYSIS_TYPE_DIRECT_SACRIFICE_CAPTURE
ANALYSIS_TYPE_DIRECT_SACRIFICE_ENPRISE
ANALYSIS_TYPE_INDIRECT_SACRIFICE
ANALYSIS_TYPE_EXCHANGE_SACRIFICE
ANALYSIS_TYPE_FORCED_SACRIFICE_TO_STOP_MATE
and the *_MATE variants
```

which is the acceptance-search notion of a sacrifice, not a static exchange
count.

## Why our label disagreed

Our `modal/classify.py` decides Brilliant from `material_given()`, a static
exchange evaluation, with thresholds we invented: `>= 200` cp given, `<= 2%`
eval loss, `>= 48%` win chance, not already winning.

On 11...Bb4 (game 189117680600) our SEE says `dxc6 bxc6` wins a knight for a
pawn, so `material_given` returns 200 and the move was labelled Brilliant.

Their engine, given the same position and our own Stockfish depth 14 numbers
(`f8b4` best, eval -1.79), returns `classificationName: "best"`, no sacrifice
type in `analysisTypes`, and this speech: "A strong move that increases the
pressure on the knight." No Brilliant.

That is a rule difference, not a numbers difference. Their check does not treat
that knight-for-pawn position as a sacrifice at all, while our static exchange
count does.

## Reproducing the static analysis

Tools, all user-level, no sudo:

1. JDK 21 at `~/Library/Java/JavaVirtualMachines/temurin-21.jdk`.
2. Ghidra 12.0.4 at `~/Applications/ghidra_12.0.4_PUBLIC` (the wasm plugin's
   12.x build targets 12.0; 12.2 fails with `NoSuchMethodError`).
3. `ghidra-wasm-plugin` 2.4.0, unzipped into
   `~/Applications/ghidra_12.0.4_PUBLIC/Ghidra/Extensions/ghidra-wasm-plugin`.

Import the module without analysis; full analysis runs out of heap even at
16 GB, because of constant propagation:

```
MAXMEM=16G analyzeHeadless /tmp/ghidra-proj Omc \
  -import explanation-engine.wasm -noanalysis
```

Without analysis the decompiler sees no instructions (`halt_trap` / `Unable to
resolve constructor`). Running only the plugin's pre-analyzer fixes that, and
the clean way is to take the extension's own instance and call `added`:

```java
AutoAnalysisManager am = AutoAnalysisManager.getAnalysisManager(currentProgram);
Analyzer pre = am.getAnalyzer("Wasm Pre-Analyzer");
pre.added(currentProgram, currentProgram.getMemory(), monitor, new MessageLog());
```

Do not schedule it through `startAnalysis`; the global queue then runs constant
propagation again and dies. Do not instantiate `wasm.analysis.WasmPreAnalyzer`
reflectively either; the script classloader cannot resolve `WasmAnalysis`.

The loader names functions `unnamed_function_<index>` where the index is the
wasm function index, so table and vtable entries map straight to names.

The feature's vtable is at data `0xc0480`; its entries map to functions 546,
4645, 551, 4647, 4646, 95, 493, 554, 4644. `run_impl` is function 5234: two
parameters (this and the message stream), 5,824 bytes, and the only function
that references `feature_brilliant_moves.cpp`.

## Blocker

The engine is Asyncify-transformed. Every function that waits on a search is
rewritten into a resume switch, so the decompiled C is full of
`if (&stack0x00000000 == 2)` and states `== 1 … 0x23`. The real code sits in the
`state == 0` blocks, and the conditions of the brilliant check are spread
across those states with the suspend bookkeeping mixed in.

What that means: `run_impl` and its helpers can be read, but exact
reconstruction of the conditions is a manual state-machine walk, not a single
decompiled function. That has not been done yet.

## What is still unknown

- The exact conditions on top of "one of those sacrifice types": eval margin,
  best or near-best requirement, "already winning" cutoff, piece-count and
  material checks.
- Which of the analysis tags is required, and how the sacrifice type is chosen
  when a move gives up more than one piece.
- Whether the Elo options change the conditions.

## Decision for our classifier

No more invented thresholds. Until the state machine is walked, `modal/classify.py`
should not label a move Brilliant from a static exchange number. The honest
options, in order:

1. Finish the static read of 5234 and port the exact condition.
2. If that stalls, restrict Brilliant to a piece sacrifice validated by the
   engine line, and say plainly that it is an approximation.
3. If neither holds, drop Brilliant from our labels.
