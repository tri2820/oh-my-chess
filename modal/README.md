# Review service

Game review as a Modal app. Send a PGN, get back chess.com's review document,
built from our own Stockfish analysis.

```
POST https://tri2820--omc-review-api.us-east.modal.run/
content-type: application/json

{ "pgn": "...", "depth": 14 }
```

Answer:

```json
{
  "cached": false,
  "depth": 14,
  "frame": { "success": { "gameReview": { "..." : "..." } } },
  "frameBytes": "CJIB...",
  "summary": {
    "players": { "white": "…", "black": "…", "result": "1-0" },
    "accuracy": { "white": 91.2, "black": 92.9 },
    "counts": { "white": { "best": 35, "blunder": 1 }, "black": { } },
    "moves": [ { "ply": 37, "san": "Bxf6", "label": "brilliant" } ]
  }
}
```

`frame` is the document as proto3 JSON, `frameBytes` is the same message
serialised with the descriptors from chess.com's bundle. The extension uses
`frameBytes` because their live review arrives as protobuf over a socket.

`GET /health` answers with the current limits. The endpoint is public: 6 reviews
an hour per address and 500 a day in total, counted only when the cache misses,
so a cached answer is never refused. Over a limit the POST answers 429.

## How it works

One Modal container per position, fanned out with `.starmap`, so a 111 ply game
comes back in about ten seconds. Results cache in a Modal Dict keyed by PGN,
depth and `VERSION` in `review.py`; bump that when labels or the document change.

| file | role |
| --- | --- |
| `review.py` | Modal app, engine fan out, cache, endpoint |
| `build.py` | engine output to labels and accuracy |
| `classify.py` | the label thresholds and accuracy formula |
| `frame.py` | the review document |
| `proto.py` | JSON to protobuf bytes |
| `descriptors.bin` | their compiled proto descriptors |

## Tests

```
python3 modal/test_frame.py     # document parses into their message
python3 modal/test_classify.py  # label thresholds
```

## Deploy

```
MODAL_IMAGE_BUILDER_VERSION=2025.06 modal deploy modal/review.py
```

The image builder variable is needed because this workspace still defaults to
the 2023 builder.

The classifier is the community approximation, not chess.com's code, so expect
it to disagree with their labels on close calls.
