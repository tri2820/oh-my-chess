# Game Review wire format

What chess.com sends to the browser when a review is produced, and what is
inside it. Everything here comes from one captured message plus their own
bundle, not from documentation.

Sample: `docs/samples/game-review-188949282674.bin`, 133,107 bytes, game
`188949282674`.

## Where it comes from

Their review page opens a websocket with their review service. The server sends
protobuf messages over it: progress frames while it computes, then one `success`
frame that carries the whole review. `/callback/analysis/game/<type>/<id>/all`
does not carry it; for an analysed game that endpoint only reports
`analysisLogExists: true`.

The transport schema is compiled into their bundle as base64
`FileDescriptorProto` blobs. Decoding them gives:

```
chesscom.ceac.v2.GameReviewResponse
   1 progress               GameReviewResponseProgress { 1: progress float }
   2 success                GameReviewResponseSuccess  { 2: game_review GameReview }
   3 failure                GameReviewResponseFailure
   4 heartbeat              Heartbeat
   5 waiting_for_capacity   WaitingForCapacity

chesscom.ceac.v2.GameReviewRequest
   1 new_game_req           6 request_options
   2 run_search_req         7 set_coach
   3 engine                 8 charm_inf_req
   4 game_evaluation_options 9 game_review_options
   5 request_metadata
```

`GameReview` itself is imported from a proto file the page never downloaded, so
its field names are not in the captured chunks. They are visible though, because
the client reads them by name: `evalGraph.evalGraphTicks`, `highlights.accuracy`,
`highlights.gameSummary`, `highlights.reportCard`, `highlights.takeaways`,
`highlights.classificationTallies`, `review.playedMoves`, `review.startingFen`,
`metadata.annotatedPgn`, `opening`.

## Top level

The captured frame starts at response field 2 (`success`), so every path below is
prefixed `2.2`:

```
2.2.1  eval_graph                 101 repeated ticks
2.2.2  highlights
2.2.3  review
2.2.4  {1: 3, 2: 10}             unmapped
2.2.5  metadata
2.2.6  opening
```

### 2.2.2 highlights

| field | contents | evidence |
| --- | --- | --- |
| 1 | small message, 75 b, holds a double and a float | unmapped |
| 3 | `{1: float, 2: float}` | 74.5505 / 74.0725, exactly the two accuracies on screen |
| 4 | classification tallies | matches every count on screen, see below |
| 5 | report card | holds 1800 and 1750, the two "Game Rating" numbers |
| 6 | takeaways | 4 items, each `{1: {1, 3: text, 4: {…}}}`; texts like "You made some mistakes in the opening. Put pawns in the center…" |
| 7 | varint, 4 | unmapped |
| 8 | 104 b, holds a double and two varints (97, 103) | unmapped |

`highlights.5` report card:

```
5.1  white
  1  repeated 3 phase reports {1: phase enum, 2: varint, 3: float}
  2  repeated 4 category reports {1..4}
  4  effective rating        1800
5.2  black
  1  repeated 3 phase reports
  4  effective rating        1750
5.3  speech text             "You had a pretty competitive game there."
```

`highlights.6` takeaways: 4 items, each `1 -> {1: varint, 3: text, 4: message}`.
Example texts: "You made some mistakes in the opening…".

### 2.2.2.4 classification tallies

`4.1` white, `4.2` black. Each is a repeated item `{1: classification enum,
2: tally}`, entries with a zero tally omit field 2.

White from the sample: `1:1, 3:5, 4:19, 5:9, 6:3, 7:4, 8:7, 9:2, 10:1`.
The screen says Book 1, Great 5, Best 19, Excellent 9, Good 3, Inaccuracy 4,
Mistake 7, Miss 1, Blunder 2. That fixes the enum:

| enum | label | enum | label |
| --- | --- | --- | --- |
| 1 | Book | 7 | Inaccuracy |
| 2 | Brilliant | 8 | Mistake |
| 3 | Great | 9 | Miss |
| 4 | Best | 10 | Blunder |
| 5 | Excellent | 11 | unmapped, always zero here |
| 6 | Good | 20 | unmapped, always zero here |

Black from the sample: `3:2, 4:18, 5:11, 6:7, 7:5, 8:2, 9:2, 10:3`, and the
screen shows Great 2, Best 18, Excellent 11, Good 7, Inaccuracy 5, Mistake 2,
Miss 2, Blunder 3. Same enum, confirmed twice.

### 2.2.3 review

```
3.1  small message, 75 b, same shape as highlights.1   unmapped
3.2  starting fen          rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1
3.3  played moves          101 repeated records, 0.7 to 1.5 KB each
3.4  final fen             3N4/p7/1p2kPK1/… b - - 14 51
```

A played move record, first one in the sample, 206 b:

```
1  varint          1        ply or index
2  move {1: {1: 12, 2: 20}, 3: 1, 4: {1: {1: 29}, 2: 22, 3: 11}}
                            the move: two square numbers, plus a nested code
4  varint          1        unmapped
5  explain line    {1: {1: {1: {9: double}}, 2: 40 char hash}}
6  speech          {1: {1: 12, 2: 20}, 1: {1: 52, 2: 36}, 2: "Show Follow-Up", 3: "Hide Follow-Up"}
7  empty message
8  {1: varint, 2: varint}
```

The per move coaching text sits under `3.3.N.9.2.5.1.1`, for example
"…This will take advantage of a mistake, Black will now have a winning
advantage." So field 9 of a move carries the spoken explanation tree.

### 2.2.5 metadata

```
5.1  {1: 1, 2: 221, 3: 1}   unmapped
5.2  annotated pgn          "\n1. d3 Nf6 2. Nd2 e6 3. e4 d5 …"
```

### 2.2.6 opening

```
6.1  "Mieses Opening"
6.2  empty message
6.3  empty message
6.4  "Mieses-Opening"       slug, the client turns it into the url
```

The client's `f$e` also reads `ecoCode` and `tcnMoves`; neither appeared in this
sample, which is why only the slug and the name are populated here.

### 2.2.1 eval graph

101 ticks, one per ply, 12 to 14 bytes each:

```
tick 1: {1: {1: <2 b message>, 2: 22, 3: 11}, 2: 1, 3: 1}
```

The client pairs tick `i` with played move `i`. The nested `{2: 22, 3: 11}` looks
like the same square pair seen in the move record, so a tick appears to be
"move + evaluation", but the evaluation itself is not in this sample's ticks,
which is consistent with the numbers the graph draws being derived on the client.

## What the client actually reads

Their report builder destructures the message, and that destructuring is the
complete list of fields their UI consumes:

```js
{ evalGraph, highlights, review, metadata, opening } = gameReview
l = review.playedMoves.map((move, i) => s$e(move, evalGraph.evalGraphTicks[i]))

gameProps = {
  annotatedPgn:          metadata.annotatedPgn,
  CAPS:                  highlights.accuracy,
  gameSummary:           highlights.gameSummary ?? review.gameSummary,
  gameSummaryCoachEmotion: highlights.gameSummaryCoachEmotion,
  reportCard:            highlights.reportCard,
  startingFen:           review.startingFen,
  takeaways:             highlights.takeaways,
  tallies:               highlights.classificationTallies,
  ...book               (opening.url, ecoCode, tcnMoves, openingName)
}
```

Per move, `s$e(move, tick)` reads:

```
move.playedMove.score              cp, mateIn, depth, pv
move.playedMove.move               the move as squares
move.playedMove.moveClassification
move.playedMove.speech
move.playedMove.showMovesButtons   variations
move.playedMove.boardMarkings      contextual arrows
move.movedColor
move.isKeyMoment                   falls back to tick.isKeyMoment
move.explainLine
move.bestAlternativeMove
move.skillsEarned
difference                         computed: bestAlternative.score.cp - played.score.cp
```

So a move record's fields map to that list, and the tick only matters through
`isKeyMoment`.

Anything not named there, their code never reads on this path. That covers
`highlights.1`, `highlights.8`, `review.1`, `2.2.4` and `metadata.1`: they are
carried in the message but ignored by the client, so they cannot be named from
the client and they cannot affect what the page draws.

## What is not understood yet

- `highlights.1`, `highlights.8`, `review.1`: the same 75 b shape in two places,
  one double and one float that do not look like real numbers. Ignored by the
  client, so only their names are missing, not their effect.
- `2.2.4 {1: 3, 2: 10}`, `metadata.1 {1: 1, 2: 221, 3: 1}`: also ignored.
- Move record fields 4, 8, and the meaning of `move.1` vs `move.4`.
- Enum values 11 and 20 in the tallies.
- Where `gameSummary` lives. The sentence on screen ("A hard-fought game that
  ended in a draw. Let's look at your best moments.") does not appear in the
  frame, so it is assembled by the client.

## Tools

- `scripts/decode-pb.py <frame>` walks the wire format with no schema and prints
  the nesting, field numbers, varints, texts and raw bytes.
- Capture a frame: open a review page, listen to the websocket, keep the first
  binary frame over 20 KB. Playwright: `page.on("websocket", ws =>
  ws.on("framereceived", f => …))`, and note `f.payload` is a Buffer, not a
  string.

## If we ever want to forge one

The shape is now known well enough to build a message: wrapper `2 -> 2 -> 2
(game_review)`, with `highlights.3` accuracy, `highlights.4` tallies,
`highlights.5` report card, `review.3` played moves, `metadata.2` annotated pgn.
What is still missing is the per move record detail and the eval tick payload,
and the fact that the page expects the frame on their own websocket, so it would
have to be injected there.
