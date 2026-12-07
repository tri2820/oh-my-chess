"""Oh My Chess review service on Modal.

POST a PGN with a bearer token, get every move labelled and an accuracy score
for both sides. Each position is analysed in its own container, so a game takes
seconds of wall time, and nothing bills while nobody asks.

    modal secret create omc-review-auth OMC_REVIEW_TOKEN=<token>
    modal deploy modal/review.py
    curl -X POST <url> -H "authorization: Bearer <token>" \
        -H 'content-type: application/json' -d '{"pgn": "..."}'
"""

import hashlib
import io
import os

import modal

app = modal.App("omc-review")

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("stockfish")
    .pip_install("chess==1.11.1", "fastapi[standard]==0.115.6")
    .add_local_python_source("classify")
)

cache = modal.Dict.from_name("omc-review-cache", create_if_missing=True)

PIECE_VALUE = {1: 100, 2: 300, 3: 300, 4: 500, 5: 900, 6: 20000}
# Bump when the classifier changes, so cached reviews are not reused.
VERSION = 2


@app.function(image=image, memory=1024, timeout=300, max_containers=120)
def analyse_position(fen: str, depth: int) -> dict:
    """One position, two lines, from White's point of view."""
    import chess
    import chess.engine

    board = chess.Board(fen)
    with chess.engine.SimpleEngine.popen_uci("/usr/games/stockfish") as engine:
        engine.configure({"Threads": 1, "Hash": 64})
        lines = engine.analyse(board, chess.engine.Limit(depth=depth), multipv=2)

    out = {"fen": fen, "cp": 0, "mate": None, "best": None, "second": None, "second_cp": None}
    for index, info in enumerate(lines[:2]):
        score = info["score"].white()
        cp, mate = score.score(), score.mate()
        pv = info.get("pv") or []
        uci = pv[0].uci() if pv else None
        if index == 0:
            out.update(cp=cp if cp is not None else 0, mate=mate, best=uci)
        else:
            out.update(second=uci, second_cp=cp if cp is not None else 0)
    return out


def material_given(board, move) -> int:
    """How much material the move hands over, 0 when it is not a sacrifice.

    Stand-in for SEE: the piece lands where a cheaper enemy piece can take it,
    and after that trade the mover is down material.
    """
    import chess

    after = board.copy()
    after.push(move)
    piece = after.piece_at(move.to_square)
    if piece is None or piece.piece_type == chess.PAWN:
        return 0
    value = PIECE_VALUE[piece.piece_type]

    attackers = after.attackers(not piece.color, move.to_square)
    if not attackers:
        return 0
    cheapest = min(PIECE_VALUE[after.piece_at(sq).piece_type] for sq in attackers)
    defenders = after.attackers(piece.color, move.to_square)
    if defenders:
        return 0
    return max(0, value - cheapest)


def run_review(body: dict) -> dict:
    import chess
    import chess.pgn
    from classify import accuracy_of, classify, move_accuracy, score_to_win_percent

    pgn = (body or {}).get("pgn") or ""
    depth = max(8, min(22, int((body or {}).get("depth") or 16)))
    if not pgn.strip():
        return {"error": "send { pgn, depth? }"}

    game = chess.pgn.read_game(io.StringIO(pgn))
    if game is None:
        return {"error": "could not parse that pgn"}

    headers = game.headers
    board = game.board()
    moves = list(game.mainline_moves())
    if not moves:
        return {"error": "that pgn has no moves"}

    fens = [board.fen()]
    for move in moves:
        board.push(move)
        fens.append(board.fen())

    key = hashlib.sha256((pgn + str(depth) + f"v{VERSION}").encode()).hexdigest()[:32]
    hit = cache.get(key)
    if hit:
        hit["cached"] = True
        return hit

    analysed = list(analyse_position.starmap([(fen, depth) for fen in fens]))

    board = game.board()
    rows = []
    accuracy = {chess.WHITE: [], chess.BLACK: []}
    counts = {chess.WHITE: {}, chess.BLACK: {}}

    for index, move in enumerate(moves):
        mover_is_white = board.turn
        here, after = analysed[index], analysed[index + 1]

        def mover_percent(entry: dict, mate_key: str = "mate") -> float:
            white = score_to_win_percent(entry["cp"], entry[mate_key])
            return white if mover_is_white else 100 - white

        best_wp = mover_percent(here)
        played_wp = mover_percent(after)
        played_uci = move.uci()
        is_best = played_uci == here["best"]

        second_wp = None
        if here["second"]:
            white = score_to_win_percent(here["second_cp"], None)
            second_wp = white if mover_is_white else 100 - white
        is_only_move = is_best and second_wp is not None and best_wp - second_wp >= 18

        given = material_given(board, move) if is_best else 0
        label = classify(
            best_wp=best_wp,
            played_wp=played_wp,
            is_best=is_best,
            is_only_move=is_only_move,
            sacrifice=given,
            best_is_mate=here["mate"] is not None and best_wp >= 99,
            played_is_mate=after["mate"] is not None and played_wp >= 99,
        )

        accuracy[mover_is_white].append(move_accuracy(best_wp, played_wp))
        counts[mover_is_white][label] = counts[mover_is_white].get(label, 0) + 1

        rows.append(
            {
                "ply": index + 1,
                "san": board.san(move),
                "uci": played_uci,
                "side": "white" if mover_is_white else "black",
                "label": label,
                "evalCp": here["cp"],
                "mate": here["mate"],
                "lossWinPct": round(max(0.0, best_wp - played_wp), 1),
                "best": here["best"],
            }
        )
        board.push(move)

    result = {
        "cached": False,
        "depth": depth,
        "players": {
            "white": headers.get("White", "?"),
            "black": headers.get("Black", "?"),
            "result": headers.get("Result", "*"),
        },
        "accuracy": {
            "white": accuracy_of(accuracy[chess.WHITE]),
            "black": accuracy_of(accuracy[chess.BLACK]),
        },
        "counts": {"white": counts[chess.WHITE], "black": counts[chess.BLACK]},
        "moves": rows,
    }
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

    web = FastAPI()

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
