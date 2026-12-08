"""Oh My Chess review service on Modal.

POST a PGN with a bearer token, get back the review document chess.com's own
review page renders. Their page asks for that document as proto3 JSON, so we
build it from our Stockfish analysis and hand it over.

    modal secret create omc-review-auth OMC_REVIEW_TOKEN=<token>
    modal deploy modal/review.py
    curl -X POST <url> -H "authorization: Bearer <token>" \
        -H 'content-type: application/json' -d '{"pgn": "..."}'
"""

import base64
import hashlib
import io
import os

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

# Bump when the classifier or the document changes, so cached reviews are not reused.
VERSION = 9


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


def run_review(body: dict) -> dict:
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
    secrets=[modal.Secret.from_name("omc-review-auth")],
)
@modal.asgi_app()
def api():
    from fastapi import FastAPI, Header, HTTPException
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
        return {"ok": True, "service": "omc-review"}

    @web.post("/")
    def post(body: dict, authorization: str | None = Header(default=None)):
        expected = os.environ.get("OMC_REVIEW_TOKEN", "")
        if not expected or authorization != f"Bearer {expected}":
            raise HTTPException(status_code=401, detail="bad token")
        return run_review(body)

    return web
