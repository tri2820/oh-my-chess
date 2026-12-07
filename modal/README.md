# Review service

Chess.com style game review as a Modal app. Send a PGN, get every move labelled
and an accuracy score for both sides.

```
POST https://tri2820--omc-review-api.us-east.modal.run/
authorization: Bearer $OMC_REVIEW_TOKEN
content-type: application/json

{ "pgn": "...", "depth": 16 }
```

Answer:

```json
{
  "cached": false,
  "depth": 16,
  "players": { "white": "…", "black": "…", "result": "1-0" },
  "accuracy": { "white": 91.2, "black": 92.9 },
  "counts": { "white": { "best": 35, "blunder": 1, … }, "black": { … } },
  "moves": [
    { "ply": 37, "san": "Bxf6", "uci": "g5f6", "side": "white",
      "label": "brilliant", "evalCp": 120, "mate": null,
      "lossWinPct": 1.6, "best": "g5f6" }
  ]
}
```

`GET /health` answers without a token.

## Deploy

```
modal secret create omc-review-auth OMC_REVIEW_TOKEN=<token>
MODAL_IMAGE_BUILDER_VERSION=2025.06 modal deploy modal/review.py
```

The image builder variable is needed because this workspace still defaults to a
2023 builder that the current client refuses.

The token lives in `~/Projects/pallas/.env` and in this project's `.env`, both as
`OMC_REVIEW_TOKEN`.

## How it works

- `analyse_position` is one Modal function per position: Stockfish from the
  Debian package, single threaded, `multipv=2`, returns both lines from White's
  point of view.
- The web function walks the PGN, asks for all positions at once with
  `.starmap`, so a game runs in parallel and finishes in seconds.
- `classify.py` turns the numbers into labels: win percent changes, accuracy by
  Lichess's formula, and heuristics for brilliant (material handed over and still
  winning), great (only move), miss (a mate was there).
- Results are cached in a Modal Dict keyed by PGN, depth and `VERSION`. Bump
  `VERSION` when the classifier changes, or old labels come back.

## Measured

| game | moves | depth | wall | cost |
| --- | --- | --- | --- | --- |
| rapid, 133 plies | 133 | 14 | 8.1 s | about 1.4 cents |
| blitz, 60 plies | 60 | 14 | 13.4 s | about 1.4 cents |

Depth 16 roughly doubles both. See `../docs/solutions.md` for why the labels are
approximate.

## Test the classifier

```
python3 modal/test_classify.py
```
