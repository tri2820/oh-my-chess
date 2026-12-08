# Oh My Chess

Unlimited puzzles and Game Review inside chess.com's own UI.

- **Puzzles:** serves Lichess puzzles into chess.com's puzzle board with no daily cap, including Lichess's rule accepting any immediate checkmate.
- **Game Review:** runs Stockfish + classification, Static Exchange Evaluation sacrifice detection, and tactical motif commentary on Modal, streaming protobuf frames straight into chess.com's native review page.

## Install

1. Open `chrome://extensions` and turn on Developer mode.
2. Click **Load unpacked** and pick `dist/`.

## Build from source

1. Deploy `modal/review.py` on Modal (see `modal/README.md`) and create `.env` with `OMC_REVIEW_URL` and `OMC_REVIEW_TOKEN`.
2. Run `bun install && bun run build` to write `dist/`.
