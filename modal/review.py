"""Oh My Chess review service on Modal.

POST a PGN, get the review document chess.com's own review page renders. Their
page asks for that document as proto3 JSON, so we build it from our Stockfish
analysis and hand it over.

The endpoint is public so anyone using the repo gets working reviews, and the
spend is bounded with two counters kept in a Modal Dict: a per-address hourly
limit and a global daily limit that only counts cache misses, since a cache hit
runs no Stockfish.

    modal deploy modal/review.py
    curl -X POST <url> -H 'content-type: application/json' -d '{"pgn": "..."}'

To point the extension at a deployment of your own, set `OMC_REVIEW_URL` in
the project's `.env` before `bun run build`.
"""

import base64
import hashlib
import io

import modal

app = modal.App("omc-review")

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("stockfish")
    .pip_install("chess==1.11.1", "fastapi[standard]==0.115.6")
    .add_local_python_source("classify", "frame", "build", "proto")
    .add_local_file("modal/descriptors.bin", "/root/descriptors.bin")
)

cache = modal.Dict.from_name("omc-review-cache", create_if_missing=True)
rate = modal.Dict.from_name("omc-review-rate", create_if_missing=True)

# Bump when the classifier or the document changes, so cached reviews are not reused.
VERSION = 9

# A 130-ply review is about 1.4 cents, so both counters keep the worst case near
# 7 dollars a day.
IP_PER_HOUR = 6
REVIEWS_PER_DAY = 500


def take(key: str, bucket: str, limit: int) -> bool:
    """Count one use in `bucket`, refusing past `limit`. One dict key per caller."""
    state = rate.get(key) or {}
    if state.get("bucket") != bucket:
        state = {"bucket": bucket, "count": 0}
    if state["count"] >= limit:
        return False
    state["count"] += 1
    rate.put(key, state)
    return True


@app.function(image=image, memory=1024, timeout=300, max_containers=120)
def analyse_position(fen: str, depth: int) -> dict:
    """One position, two lines, from White's point of view."""
    import chess
    import chess.engine

    board = chess.Board(fen)
    with chess.engine.SimpleEngine.popen_uci("/usr/games/stockfish") as engine:
        engine.configure({"Threads": 1, "Hash": 64})
        lines = engine.analyse(board, chess.engine.Limit(depth=depth), multipv=2)

    out = {
        "fen": fen,
        "cp": 0,
        "mate": None,
        "depth": depth,
        "best": None,
        "second": None,
        "second_cp": None,
        "second_mate": None,
    }
    for index, info in enumerate(lines[:2]):
        score = info["score"].white()
        cp, mate = score.score(), score.mate()
        pv = info.get("pv") or []
        uci = pv[0].uci() if pv else None
        if index == 0:
            out.update(
                cp=cp if cp is not None else 0,
                mate=mate,
                depth=info.get("depth") or depth,
                best=uci,
                pv=[move.uci() for move in pv[:6]],
            )
        else:
            out.update(
                second=uci,
                second_cp=cp if cp is not None else 0,
                second_mate=mate,
            )
    return out


def run_review(body: dict, admit=None) -> dict:
    import chess.pgn

    from build import build_result
    from proto import to_bytes

    pgn = (body or {}).get("pgn") or ""
    depth = max(8, min(22, int((body or {}).get("depth") or 14)))
    if not pgn.strip():
        return {"error": "send { pgn, depth? }"}

    game = chess.pgn.read_game(io.StringIO(pgn))
    if game is None:
        return {"error": "could not parse that pgn"}
    moves = list(game.mainline_moves())
    if not moves:
        return {"error": "that pgn has no moves"}

    key = hashlib.sha256((pgn + str(depth) + f"v{VERSION}").encode()).hexdigest()[:32]
    hit = cache.get(key)
    if hit:
        hit["cached"] = True
        return hit

    if admit is not None:
        refusal = admit()
        if refusal:
            return {"error": refusal}

    board = game.board()
    fens = [board.fen()]
    for move in moves:
        board.push(move)
        fens.append(board.fen())

    analysed = list(analyse_position.starmap([(fen, depth) for fen in fens]))
    result = build_result(pgn, depth, analysed)
    if "error" not in result:
        result["frameBytes"] = base64.b64encode(to_bytes(result["frame"])).decode()
        cache.put(key, result)
    return result


@app.function(
    image=image,
    memory=2048,
    timeout=900,
)
@modal.asgi_app()
def api():
    from datetime import datetime, timezone

    from fastapi import FastAPI, HTTPException, Request
    from fastapi.middleware.cors import CORSMiddleware

    web = FastAPI()
    web.add_middleware(
        CORSMiddleware,
        allow_origins=["https://www.chess.com"],
        allow_methods=["POST", "GET", "OPTIONS"],
        allow_headers=["authorization", "content-type"],
    )

    @web.get("/health")
    def health():
        return {
            "ok": True,
            "service": "omc-review",
            "version": VERSION,
            "limits": {"ipPerHour": IP_PER_HOUR, "perDay": REVIEWS_PER_DAY},
        }

    @web.post("/")
    def post(body: dict, request: Request):
        # Modal sets the connection's client address in the ASGI scope and strips
        # any X-Forwarded-For the caller wrote, so this cannot be spoofed.
        address = request.client.host if request.client else "unknown"
        now = datetime.now(timezone.utc)

        def admit() -> str | None:
            if not take(f"ip:{address}", now.strftime("%Y-%m-%dT%H"), IP_PER_HOUR):
                return "too many reviews from this address, try again later"
            if not take("global", now.strftime("%Y-%m-%d"), REVIEWS_PER_DAY):
                return "the public review service is at its daily limit, try again tomorrow"
            return None

        result = run_review(body, admit)
        if result.get("error") in {
            "too many reviews from this address, try again later",
            "the public review service is at its daily limit, try again tomorrow",
        }:
            raise HTTPException(status_code=429, detail=result["error"])
        return result

    return web
