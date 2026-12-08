# Game review

chess.com computes Game Review server side and sends their review page one
document, which the page draws: accuracy, the classification tallies, the move
list icons, the eval graph, the coach text. Their daily limit blocks producing
that document for a game they have not reviewed.

This extension produces the document itself and feeds it to their page, so the
review runs in their UI with our numbers.

## What happens on a click

```
game page          click "Game Review"
                       |
             GET /callback/analysis/user/allowed  ->  { allowed: true, quotaType: "day" }
                       |
             their own code opens /analysis/game/<type>/<id>?tab=review
                       |
review page    GET /callback/analysis/game/<type>/<id>/all
                       |
             saved analysis?  pass their response through
             no analysis?     answer analysisLogExists: true, data: null
                       |
             their code clears uiLocked and opens
             wss://analysis.chess.com/v2/game-review
                       |
             we answer that socket: our service, progress frames, the document
                       |
             their client decodes the document and draws the review
```

The play page is not hijacked. We only answer the permission request, so their
own click handler decides the rest: the same-tab feature flag, the `_blank` tab,
Safari's anchor fallback, the game over dialog and the tally. Guests never ask;
their click opens the sign-up dialog, which is left alone.

The review page has two arrival paths. Saved analysis comes as proto3 JSON in
`data.analysis` of the `/all` response; live analysis comes as binary protobuf
frames over the socket. A saved analysis is used as is. Otherwise we use the
socket, which has a progress state their UI already draws and no short HTTP
timeout.

## The flags their page copies at boot

`ZJ()` in their analysis bundle copies `window.chesscom.analysis` into the
feature-control store. On a limited account `canViewMoveFeedback` and
`canViewCoachCommentary` are false even when a review exists, which leaves the
move feedback and coach panels blank. We set these to true before the analysis
bundle runs:

```
canViewMoveFeedback
canViewCoachCommentary
canViewCompleteBasicAnalysis
```

`canCreate` and `locked` are not forged. Their `/all` handler clears `uiLocked`
for a logged in user (`oht`), and that is the gate `eZ()` reads. The library
flags (`canAddToLibrary`, `canSaveLibraryGames`, `canConfigure`) are not read by
any review panel, so they stay theirs.

## The PGN

The PGN is rebuilt from the `GameReviewRequest` their client sends on the socket
(`new_game_req.new_game.game`), including the starting position when it is not
the standard one. That is the move list currently on the board, so the document
always matches the client's played-move count, which `Hut` checks before it
accepts a document.

`window.chesscom.analysis.pgn` is only the PGN the page booted with. The analysis
app can load another game without a full page load, so the boot PGN is used only
as a fallback, and only when its `gameId` matches the id in the URL. Otherwise
the socket gets a `failure` frame instead of a document for the wrong game.

## The document

`modal/frame.py` builds it, `modal/proto.py` serialises it with the descriptors
compiled into their own bundle (`modal/descriptors.bin`), so field numbers and
enum names are theirs. `modal/test_frame.py` parses the result back into
`chesscom.ceac.v2.GameReviewResponse` and fails on any typo.

Per move their page reads:

```
review.played_moves[i].played_move.move                  from / to / promotion
review.played_moves[i].played_move.move_classification   the icon
review.played_moves[i].played_move.score                 eval after the move
review.played_moves[i].best_alternative_move             the better move, if any
review.played_moves[i].moved_color, is_key_moment
eval_graph.eval_graph_ticks[i]                           one per ply, the graph
highlights.accuracy                                      two floats
highlights.classification_tallies                        the counts
metadata.annotated_pgn                                   for sharing
```

The alignment rule matters: their client rejects a document whose
`played_moves` count differs from the game's ply count ("Analysis response did
not align with the played moves"), so the document must be generated for the
exact game.

## The socket frames

We send `GameReviewResponse` bytes, one frame per websocket message:

```
progress  field 1, { progress: float }        while the service works
success   field 2, { game_review: bytes }     the document from the service
failure   field 3, { reason: string }         when there is no document
```

Message lengths are varints, so a frame of 128 bytes or more takes a two byte
length. The success frame is the service's `GameReviewResponse` untouched; the
progress and failure frames are assembled in the page.

## What we do not fill

`game_summary` carries our own one-line summary. Report card phase and category
stats, takeaways and the per move coach speech are left empty, so those panels
stay blank while the tally row, the icons and the graph are ours.

## Files

| file | role |
| --- | --- |
| `src/reviewgate.ts` | answers the play page's `/allowed` check |
| `src/reviewframe.ts` | `/all` answer, review flags, review socket |
| `src/reviewrequest.ts` | the socket request's game, rebuilt as PGN |
| `src/reviewrelay.ts` | page script to extension messaging |
| `src/background.ts` | calls the service, holds the token |
| `modal/review.py` | Modal app, engine fan out, cache |
| `modal/build.py` | engine output to labels and accuracy |
| `modal/frame.py` | labels to their document |
| `modal/proto.py` | document to protobuf bytes |
