# Oh My Chess

Unlimited puzzles and Game Review inside chess.com's own UI.

- **Puzzles:** serves Lichess puzzles into chess.com's puzzle board with no daily cap, including Lichess's rule accepting any immediate checkmate.
- **Game Review:** runs Stockfish + classification, Static Exchange Evaluation sacrifice detection, and tactical motif commentary on Modal, streaming protobuf frames straight into chess.com's native review page.

## Install

1. Run `bun install && bun run build` to write `dist/`.
2. Open `chrome://extensions` and turn on Developer mode.
3. Click **Load unpacked** and pick `dist/`.

The build calls the public review service at `tri2820--omc-review-api.us-east.modal.run`
with no token, so Game Review works out of the box. It allows 6 reviews an hour
per address and 500 a day in total.

## Build from source

1. `bun install && bun run build` writes `dist/`.
2. To run reviews on your own Modal app, deploy `modal/review.py` (see
   `modal/README.md`) and set `OMC_REVIEW_URL` in `.env` before building.
