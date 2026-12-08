"""Turn engine output into the review document, with no Modal or engine calls.

Split out of ``review.py`` so the whole mapping can be tested locally against
chess.com's own descriptors, without deploying anything.
"""

import io
import re

import chess
import chess.pgn

from classify import accuracy_of, classify, move_accuracy, score_to_win_percent
from frame import build_review

PIECE_VALUE = {1: 100, 2: 300, 3: 300, 4: 500, 5: 900, 6: 20000}
KEY_MOMENTS = {"brilliant", "great", "miss", "blunder"}
NO_BEST_ALTERNATIVE = {"book", "brilliant", "great", "best", "forced"}

# A small opening book keyed by words in the PGN's opening name or ECOUrl.
# Each line is the UCI prefix we mark as book when the game follows it.
BOOK_LINES = {
    "mieses": ("d2d3",),
    "alekhine": ("e2e4", "g8f6"),
    "caro kann": ("e2e4", "c7c6"),
    "french": ("e2e4", "e7e6"),
    "scandinavian": ("e2e4", "d7d5"),
    "pirc": ("e2e4", "d7d6", "d2d4", "g8f6", "b1c3", "g7g6"),
    "modern": ("e2e4", "g7g6"),
    "italian": ("e2e4", "e7e5", "g1f3", "b8c6", "f1c4"),
    "ruy lopez": ("e2e4", "e7e5", "g1f3", "b8c6", "f1b5"),
    "spanish": ("e2e4", "e7e5", "g1f3", "b8c6", "f1b5"),
    "scotch": ("e2e4", "e7e5", "g1f3", "b8c6", "d2d4"),
    "vienna": ("e2e4", "e7e5", "b1c3"),
    "kings gambit": ("e2e4", "e7e5", "f2f4"),
    "petrov": ("e2e4", "e7e5", "g1f3", "g8f6"),
    "philidor": ("e2e4", "e7e5", "g1f3", "d7d6"),
    "four knights": ("e2e4", "e7e5", "g1f3", "b8c6", "b1c3", "g8f6"),
    "bishop opening": ("e2e4", "e7e5", "f1c4"),
    "center game": ("e2e4", "e7e5", "d2d4"),
    "danish": ("e2e4", "e7e5", "d2d4", "e5d4", "c2c3"),
    "kings indian attack": ("g1f3", "d7d5", "g2g3"),
    "queens gambit": ("d2d4", "d7d5", "c2c4"),
    "london": ("d2d4", "d7d5", "g1f3", "g8f6", "c1f4"),
    "colle": ("d2d4", "d7d5", "g1f3", "g8f6", "e2e3"),
    "slav": ("d2d4", "d7d5", "c2c4", "c7c6"),
    "semi slav": ("d2d4", "d7d5", "c2c4", "e7e6"),
    "kings indian": ("d2d4", "g8f6", "c2c4", "g7g6"),
    "nimzo indian": ("d2d4", "g8f6", "c2c4", "e7e6", "b1c3", "f8b4"),
    "queens indian": ("d2d4", "g8f6", "c2c4", "e7e6", "g1f3", "b7b6"),
    "bogo indian": ("d2d4", "g8f6", "c2c4", "e7e6", "g1f3", "f8b4"),
    "grunfeld": ("d2d4", "g8f6", "c2c4", "g7g6", "b1c3", "d7d5"),
    "benoni": ("d2d4", "g8f6", "c2c4", "c7c5"),
    "benko": ("d2d4", "g8f6", "c2c4", "c7c5", "d4d5", "b7b5"),
    "dutch": ("d2d4", "f7f5"),
    "catalan": ("d2d4", "g8f6", "c2c4", "e7e6", "g2g3"),
    "trompowsky": ("d2d4", "g8f6", "c1g5"),
    "english": ("c2c4",),
    "reti": ("g1f3",),
    "bird": ("f2f4",),
    "polish": ("b2b4",),
}

RESULT_ENUM = {
    "1-0": "RESULT_WHITE_WIN",
    "0-1": "RESULT_BLACK_WIN",
    "1/2-1/2": "RESULT_DRAW",
}


def _normalize(value: str) -> str:
    value = value.lower().replace("'", "").replace("’", "")
    return re.sub(r"[^a-z0-9]+", " ", value).strip()


def _captured_value(board, move) -> int:
    if not board.is_capture(move):
        return 0
    if board.is_en_passant(move):
        return PIECE_VALUE[chess.PAWN]
    target = board.piece_at(move.to_square)
    return PIECE_VALUE[target.piece_type] if target is not None else 0


def _promotion_gain(move) -> int:
    if move.promotion is None:
        return 0
    return PIECE_VALUE[move.promotion] - PIECE_VALUE[chess.PAWN]


def static_exchange_gain(board, square: int) -> int:
    """Material the side to move can win by initiating legal captures on ``square``.

    Uses legal captures so pins, checks, king safety, promotions, and X-ray
    batteries along files/diagonals are handled accurately.
    """
    target = board.piece_at(square)
    if target is None or target.color == board.turn:
        return 0

    captures = [
        move
        for move in board.legal_moves
        if move.to_square == square and board.is_capture(move)
    ]
    if not captures:
        return 0

    def attacker_cost(move) -> int:
        mover = board.piece_at(move.from_square)
        base = PIECE_VALUE[mover.piece_type] if mover is not None else 0
        return base + _promotion_gain(move)

    least_cost = min(attacker_cost(move) for move in captures)
    candidates = [move for move in captures if attacker_cost(move) == least_cost]

    best_gain = 0
    target_val = PIECE_VALUE[target.piece_type]
    for move in candidates:
        immediate = target_val + _promotion_gain(move)
        nxt = board.copy()
        nxt.push(move)
        gain = immediate - static_exchange_gain(nxt, square)
        if gain > best_gain:
            best_gain = gain
    return best_gain


def _max_enemy_see(board, friendly_color: bool) -> int:
    """Worst single-square SEE loss currently suffered by ``friendly_color``."""
    worst = 0
    for sq, piece in board.piece_map().items():
        if piece.color != friendly_color or piece.piece_type == chess.KING:
            continue
        loss = static_exchange_gain(board, sq)
        if loss > worst:
            worst = loss
    return worst


def material_given(board, move) -> int:
    """Net material voluntarily sacrificed by ``move`` (0 when not a sacrifice).

    Covers both:
    1. Moving/capturing onto an enemy-controlled square where the full static
       exchange loses more material than the move just won (including defended
       piece or exchange sacrifices like Rxf7!).
    2. Leaving another friendly piece en prise elsewhere on the board when a
       safe alternative existed (excludes inescapable forks/traps where every
       legal move already lost >= 200 cp).
    """
    mover_color = board.turn
    won_now = _captured_value(board, move) + _promotion_gain(move)

    after = board.copy()
    after.push(move)

    # 1. Sacrifice on the destination square of the move itself.
    dest_piece = after.piece_at(move.to_square)
    dest_sac = 0
    if dest_piece is not None and dest_piece.piece_type != chess.KING:
        dest_sac = max(0, static_exchange_gain(after, move.to_square) - won_now)

    # 2. Leaving another friendly non-pawn piece hanging elsewhere.
    other_loss = 0
    for sq, piece in after.piece_map().items():
        if (
            sq == move.to_square
            or piece.color != mover_color
            or piece.piece_type in (chess.PAWN, chess.KING)
        ):
            continue
        loss = static_exchange_gain(after, sq) - won_now
        if loss > other_loss:
            other_loss = loss

    if other_loss >= 200 and other_loss > dest_sac:
        # Confirm it was voluntary: did at least one legal move avoid losing >= 200 cp?
        can_save = False
        for alt in board.legal_moves:
            if alt == move:
                continue
            alt_won = _captured_value(board, alt) + _promotion_gain(alt)
            alt_board = board.copy()
            alt_board.push(alt)
            if _max_enemy_see(alt_board, mover_color) - alt_won < 200:
                can_save = True
                break
        if not can_save:
            other_loss = 0

    return max(dest_sac, other_loss)


def opening_of(headers: dict) -> dict | None:
    name = (headers.get("Opening") or "").strip()
    eco_url = (headers.get("ECOUrl") or "").strip()
    eco = (headers.get("ECO") or "").strip()
    slug = eco_url.rstrip("/").rsplit("/", 1)[-1] if eco_url else ""
    if not name and slug:
        name = slug.replace("-", " ")
    if not slug and name:
        slug = re.sub(r"[^A-Za-z0-9]+", "-", name).strip("-")
    if not name and not slug and not eco:
        return None

    out = {}
    if name:
        out["openingName"] = name
    if eco:
        out["ecoCode"] = eco
    if slug:
        # The client turns this slug into the openings route, so keep it a slug
        # even when the PGN carries a full ECOUrl.
        out["url"] = slug
    return out


def book_length(opening: dict | None, moves: list[str]) -> int:
    if not opening:
        return 0
    text = _normalize(
        " ".join(filter(None, [opening.get("openingName", ""), opening.get("url", "")]))
    )
    if not text:
        return 0

    matched = 0
    for key, line in BOOK_LINES.items():
        if key not in text:
            continue
        length = 0
        for index, uci in enumerate(line):
            if index < len(moves) and moves[index] == uci:
                length = index + 1
            else:
                break
        matched = max(matched, length)
    if matched:
        return matched
    # A named opening we do not carry still gets its first two plies marked.
    return min(2, len(moves))


def rating_of(headers: dict, side: str) -> int:
    try:
        return int(headers.get(side + "Elo") or 0)
    except ValueError:
        return 0


def phase_of(board, index: int, book_count: int, total: int) -> str:
    non_pawn = sum(
        PIECE_VALUE[piece.piece_type]
        for piece in board.piece_map().values()
        if piece.piece_type not in (chess.PAWN, chess.KING)
    )
    queens = any(piece.piece_type == chess.QUEEN for piece in board.piece_map().values())
    if non_pawn <= 1300 or (not queens and non_pawn <= 2000):
        return "endgame"
    opening_limit = max(book_count, min(20, max(4, total // 2)))
    return "opening" if index < opening_limit else "middlegame"


def result_of(headers: dict, board) -> dict | None:
    out = {}
    if headers.get("Result") in RESULT_ENUM:
        out["result"] = RESULT_ENUM[headers["Result"]]
    if board.is_checkmate():
        out["resultType"] = "RESULT_TYPE_CHECKMATE"
    elif board.is_stalemate():
        out["resultType"] = "RESULT_TYPE_STALEMATE"
    elif board.is_insufficient_material():
        out["resultType"] = "RESULT_TYPE_INSUFFICIENT_MATERIAL"
    return out or None


def score_cp(entry: dict) -> int:
    """The entry's score in centipawns, with mate clamped like their client."""
    if entry.get("mate") is not None:
        return 1000 if entry["mate"] > 0 else -1000
    return int(entry.get("cp") or 0)


def san_line(board, moves: list[str]) -> list[str]:
    copy = board.copy()
    line = []
    for uci in moves:
        try:
            move = chess.Move.from_uci(uci)
            line.append(copy.san(move))
            copy.push(move)
        except (ValueError, AssertionError):
            break
    return line



PIECE_NAME = {
    chess.PAWN: "pawn",
    chess.KNIGHT: "knight",
    chess.BISHOP: "bishop",
    chess.ROOK: "rook",
    chess.QUEEN: "queen",
    chess.KING: "king",
}

RAY_DIRS = {
    chess.BISHOP: [(-1, -1), (-1, 1), (1, -1), (1, 1)],
    chess.ROOK: [(-1, 0), (1, 0), (0, -1), (0, 1)],
    chess.QUEEN: [(-1, -1), (-1, 1), (1, -1), (1, 1), (-1, 0), (1, 0), (0, -1), (0, 1)],
}


def _fork_targets(board_after, attacker_sq: int) -> list[tuple[int, str]]:
    """Enemy pieces simultaneously threatened profitably from ``attacker_sq``."""
    attacker = board_after.piece_at(attacker_sq)
    if attacker is None:
        return []
    att_val = PIECE_VALUE[attacker.piece_type]
    enemy = not attacker.color
    targets: list[tuple[int, str]] = []
    for sq in board_after.attacks(attacker_sq):
        victim = board_after.piece_at(sq)
        if victim is None or victim.color != enemy:
            continue
        if victim.piece_type == chess.KING:
            targets.append((PIECE_VALUE[chess.KING], "king"))
            continue
        vic_val = PIECE_VALUE[victim.piece_type]
        if vic_val < 300:
            continue
        defended = bool(board_after.attackers(enemy, sq))
        if vic_val > att_val or not defended:
            targets.append((vic_val, f"{PIECE_NAME[victim.piece_type]} on {chess.square_name(sq)}"))
    targets.sort(key=lambda item: -item[0])
    return targets


def _ray_pin_or_skewer(board_after, attacker_sq: int) -> str | None:
    """Detect a new pin or skewer created by a sliding piece on ``attacker_sq``."""
    attacker = board_after.piece_at(attacker_sq)
    if attacker is None or attacker.piece_type not in RAY_DIRS:
        return None
    att_val = PIECE_VALUE[attacker.piece_type]
    enemy = not attacker.color
    f0, r0 = chess.square_file(attacker_sq), chess.square_rank(attacker_sq)

    for df, dr in RAY_DIRS[attacker.piece_type]:
        f, r = f0 + df, r0 + dr
        first = None
        second = None
        while 0 <= f < 8 and 0 <= r < 8:
            sq = chess.square(f, r)
            p = board_after.piece_at(sq)
            if p is not None:
                if p.color != enemy:
                    break
                if first is None:
                    first = (sq, p)
                else:
                    second = (sq, p)
                    break
            f += df
            r += dr
        if first is None or second is None:
            continue
        sq1, p1 = first
        sq2, p2 = second
        if p1.piece_type == chess.PAWN and p2.piece_type != chess.KING:
            continue
        v1, v2 = PIECE_VALUE[p1.piece_type], PIECE_VALUE[p2.piece_type]
        n1 = f"{PIECE_NAME[p1.piece_type]} on {chess.square_name(sq1)}"
        n2 = "king" if p2.piece_type == chess.KING else f"{PIECE_NAME[p2.piece_type]} on {chess.square_name(sq2)}"
        if p2.piece_type == chess.KING or (v2 > v1 and v2 > att_val):
            return f"pins the {n1} to the {n2}"
        if (p1.piece_type == chess.KING or v1 > att_val) and v1 > v2 >= 300:
            return f"skewers the {n1} and the {n2}"
    return None


def _is_passed_pawn(board_after, sq: int, color: bool) -> bool:
    file_idx = chess.square_file(sq)
    rank_idx = chess.square_rank(sq)
    enemy = not color
    for sq_e, piece in board_after.piece_map().items():
        if piece.color != enemy or piece.piece_type != chess.PAWN:
            continue
        if abs(chess.square_file(sq_e) - file_idx) > 1:
            continue
        er = chess.square_rank(sq_e)
        if (color == chess.WHITE and er > rank_idx) or (color == chess.BLACK and er < rank_idx):
            return False
    return True


def _mover_mate(entry: dict, mover_is_white: bool) -> int | None:
    mate = entry.get("mate")
    if mate is None:
        return None
    return mate if mover_is_white else -mate


def describe_move(
    *,
    board,
    after_board,
    move,
    san: str,
    label: str,
    sacrifice: int,
    phase: str,
    opening: dict | None,
    here: dict,
    after: dict,
    best_uci: str | None,
    best_san: str,
    pv: list[str],
    pv_san: list[str],
    played_wp: float,
) -> str:
    """Pattern-match concrete board and PV motifs into a 1-2 sentence coach line."""
    mover_is_white = board.turn
    moved_piece = board.piece_at(move.from_square)
    moved_name = PIECE_NAME.get(moved_piece.piece_type, "piece") if moved_piece else "piece"
    to_name = chess.square_name(move.to_square)

    if label == "book":
        op_name = (opening or {}).get("openingName")
        if op_name:
            return f"{san} is a standard {op_name} book move."
        return f"{san} is a standard opening move."

    if label == "forced":
        return f"{san} is forced, the only legal move."

    if after_board.is_checkmate():
        return f"{san} delivers checkmate."

    mate_before = _mover_mate(here, mover_is_white)
    mate_after = _mover_mate(after, mover_is_white)

    if mate_after is not None and mate_after > 0:
        if label == "brilliant" and sacrifice >= 200:
            return f"{san} sacrifices a {moved_name} to force checkmate in {mate_after}."
        cont = f", continuing with {pv_san[0]}" if pv_san else ""
        return f"{san} forces checkmate in {mate_after}{cont}."

    # Mistakes, blunders, misses, and inaccuracies: explain the refutation + best alternative.
    if label in {"blunder", "mistake", "miss", "inaccuracy"}:
        fix = f" {best_san} was best." if best_san and best_san != san else ""
        if mate_after is not None and mate_after < 0:
            via = f" starting with {pv_san[0]}" if pv_san else ""
            return f"{san} allows checkmate in {abs(mate_after)}{via}.{fix}"

        if mate_before is not None and mate_before > 0 and best_san:
            return f"{san} misses checkmate in {mate_before} starting with {best_san}."

        if pv and pv_san:
            try:
                punish = chess.Move.from_uci(pv[0])
                if punish in after_board.legal_moves:
                    if after_board.is_capture(punish):
                        victim = after_board.piece_at(punish.to_square)
                        vic_val = _captured_value(after_board, punish)
                        after_punish = after_board.copy()
                        after_punish.push(punish)
                        net_drop = vic_val - static_exchange_gain(after_punish, punish.to_square)
                        if victim is not None and net_drop >= 100:
                            vic_name = PIECE_NAME[victim.piece_type]
                            punish_sq = chess.square_name(punish.to_square)
                            if punish.to_square == move.to_square:
                                return f"{san} puts your {moved_name} on an unsafe square, allowing {pv_san[0]}.{fix}"
                            return f"{san} leaves your {vic_name} on {punish_sq} vulnerable to {pv_san[0]}.{fix}"
                    else:
                        after_punish = after_board.copy()
                        after_punish.push(punish)
                    forks = _fork_targets(after_punish, punish.to_square)
                    if len(forks) >= 2:
                        return f"{san} allows {pv_san[0]}, forking your {forks[0][1]} and {forks[1][1]}.{fix}"
            except ValueError:
                pass

        if best_uci and best_san:
            try:
                bm = chess.Move.from_uci(best_uci)
                if bm in board.legal_moves and board.is_capture(bm):
                    target = board.piece_at(bm.to_square)
                    won = _captured_value(board, bm)
                    b_after = board.copy()
                    b_after.push(bm)
                    if target is not None and won - static_exchange_gain(b_after, bm.to_square) >= 200:
                        t_name = PIECE_NAME[target.piece_type]
                        t_sq = chess.square_name(bm.to_square)
                        return f"{san} misses winning the {t_name} on {t_sq} with {best_san}."
            except ValueError:
                pass

        if pv_san:
            return f"{san} allows {pv_san[0]} and gives up ground.{fix}"
        return f"{san} loses part of your advantage.{fix}"

    # Brilliant move: explain whether the moved piece was sacrificed or another piece was left offered.
    if label == "brilliant":
        won_now = _captured_value(board, move) + _promotion_gain(move)
        dest_sac = max(0, static_exchange_gain(after_board, move.to_square) - won_now)
        followup = f", setting up {pv_san[1]}" if len(pv_san) >= 2 else " for a strong attack"
        if dest_sac >= 200:
            return f"{san} brilliantly sacrifices a {moved_name} on {to_name}{followup}."
        for sq, piece in after_board.piece_map().items():
            if sq != move.to_square and piece.color == mover_is_white and piece.piece_type not in (chess.PAWN, chess.KING):
                if static_exchange_gain(after_board, sq) - won_now >= 200:
                    p_name = PIECE_NAME[piece.piece_type]
                    return f"{san} brilliantly leaves the {p_name} on {chess.square_name(sq)} offered{followup}."
        return f"{san} brilliantly sacrifices material{followup}."

    # Strong/constructive moves: detect concrete motifs.
    if board.is_castling(move):
        side = "kingside" if chess.square_file(move.to_square) == 6 else "queenside"
        return f"{san} castles {side} to tuck the king away and activate the rook."

    if move.promotion is not None:
        return f"{san} promotes the pawn to a {PIECE_NAME[move.promotion]}."

    forks = _fork_targets(after_board, move.to_square)
    if len(forks) >= 2:
        return f"{san} forks the {forks[0][1]} and {forks[1][1]}."

    ray_motif = _ray_pin_or_skewer(after_board, move.to_square)
    if ray_motif:
        return f"{san} {ray_motif}."

    if board.is_capture(move):
        cap_val = _captured_value(board, move)
        target = board.piece_at(move.to_square)
        cap_name = "pawn" if board.is_en_passant(move) else PIECE_NAME.get(target.piece_type, "piece")
        net_win = cap_val - static_exchange_gain(after_board, move.to_square)
        if net_win >= 200:
            return f"{san} wins a {cap_name} on {to_name}."
        if net_win >= 100 and cap_val == 100:
            return f"{san} wins a pawn on {to_name}."
        if abs(net_win) <= 50 and cap_val >= 300:
            return f"{san} trades {cap_name}s on {to_name}."

    if moved_piece and moved_piece.piece_type == chess.PAWN and _is_passed_pawn(after_board, move.to_square, mover_is_white):
        rank_num = chess.square_rank(move.to_square) + 1
        if (mover_is_white and rank_num >= 5) or (not mover_is_white and rank_num <= 4):
            return f"{san} pushes the passed {to_name[0]}-pawn closer to promotion."

    if phase == "opening" and moved_piece and moved_piece.piece_type in (chess.KNIGHT, chess.BISHOP):
        back_rank = 0 if mover_is_white else 7
        if chess.square_rank(move.from_square) == back_rank:
            return f"{san} develops the {moved_name} to an active square."

    if label == "great":
        if played_wp >= 60:
            return f"{san} is the only move that keeps your winning advantage."
        return f"{san} is the only move that holds the position together."

    if after_board.is_check():
        return f"{san} checks the king and keeps the initiative."

    if pv_san:
        return f"{san} keeps your pieces active, preparing against {pv_san[0]}."
    return f"{san} keeps your position solid and well coordinated."

def build_result(pgn: str, depth: int, analysed: list[dict]) -> dict:
    """One entry per position, starting position first."""
    game = chess.pgn.read_game(io.StringIO(pgn))
    if game is None:
        return {"error": "could not parse that pgn"}

    headers = {k: v for k, v in game.headers.items()}
    board = game.board()
    starting_fen = board.fen()
    moves = list(game.mainline_moves())
    if not moves:
        return {"error": "that pgn has no moves"}
    if len(analysed) != len(moves) + 1:
        return {"error": "analysis does not cover the game"}

    opening = opening_of(headers)
    book_count = book_length(opening, [move.uci() for move in moves])
    total = len(moves)

    rows = []
    plies = []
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
        is_best = played_uci == here.get("best")
        gap = (
            score_cp(here) - score_cp(after)
            if mover_is_white
            else score_cp(after) - score_cp(here)
        )

        second_wp = None
        if here.get("second"):
            white = score_to_win_percent(here["second_cp"], here.get("second_mate"))
            second_wp = white if mover_is_white else 100 - white
        is_only_move = is_best and second_wp is not None and best_wp - second_wp >= 18

        near_best = is_best or max(0.0, best_wp - played_wp) <= 2.0
        is_forced = board.legal_moves.count() == 1
        given = material_given(board, move) if (near_best and not is_forced) else 0
        # Not Brilliant if the player was already completely winning even on the
        # 2nd-best move (e.g. already up heavy material with >= 92% win chance).
        already_winning = second_wp is not None and second_wp >= 92.0
        label = classify(
            best_wp=best_wp,
            played_wp=played_wp,
            is_best=is_best,
            is_only_move=is_only_move,
            sacrifice=given,
            best_is_mate=here["mate"] is not None and best_wp >= 99,
            played_is_mate=after["mate"] is not None and played_wp >= 99,
            is_forced=is_forced,
            already_winning=already_winning,
        )
        if index < book_count:
            label = "book"

        move_accuracy_value = move_accuracy(best_wp, played_wp)
        accuracy[mover_is_white].append(move_accuracy_value)
        counts[mover_is_white][label] = counts[mover_is_white].get(label, 0) + 1

        san = board.san(move)
        tactic = (
            board.is_capture(move)
            or board.gives_check(move)
            or move.promotion is not None
        )
        after_board = board.copy()
        after_board.push(move)

        pv = [uci for uci in (after.get("pv") or []) if uci][:3]
        pv_san = san_line(after_board, pv)
        best_pv = [uci for uci in (here.get("pv") or []) if uci][:4]
        if not best_pv and here.get("best"):
            best_pv = [here["best"]]
        best_pv_san = san_line(board, best_pv)
        best_san = best_pv_san[0] if best_pv_san else ""

        best = None
        if (
            label not in NO_BEST_ALTERNATIVE
            and here.get("best")
            and not is_best
            and gap >= 0
        ):
            # Their graph subtracts played.score from bestAlternative.score, so
            # the alternative keeps the evaluation from before the move. On a
            # best move the alternative is omitted and the column stays at 0.
            best = {
                "uci": here["best"],
                "cp": here.get("cp"),
                "mate": here.get("mate"),
                "depth": here.get("depth") or depth,
                "san": best_san,
                "pv": best_pv,
                "pv_san": best_pv_san,
            }

        rows.append(
            {
                "ply": index + 1,
                "san": san,
                "uci": played_uci,
                "side": "white" if mover_is_white else "black",
                "label": label,
                "evalCp": here["cp"],
                "mate": here["mate"],
                "lossWinPct": round(max(0.0, best_wp - played_wp), 1),
                "accuracy": move_accuracy_value,
                "best": here["best"],
            }
        )
        phase = phase_of(after_board, index, book_count, total)
        speech_text = describe_move(
            board=board,
            after_board=after_board,
            move=move,
            san=san,
            label=label,
            sacrifice=given,
            phase=phase,
            opening=opening,
            here=here,
            after=after,
            best_uci=here.get("best"),
            best_san=best_san,
            pv=pv,
            pv_san=pv_san,
            played_wp=played_wp,
        )
        plies.append(
            {
                "ply": index + 1,
                "uci": played_uci,
                "san": san,
                "color": "white" if mover_is_white else "black",
                "label": label,
                "cp": after["cp"],
                "mate": after["mate"],
                "depth": after.get("depth") or depth,
                "key": label in KEY_MOMENTS,
                "best": best,
                "phase": phase,
                "accuracy": move_accuracy_value,
                "tactic": tactic,
                "pv": pv,
                "pv_san": pv_san,
                "speech": speech_text,
            }
        )
        board.push(move)

    accuracies = {
        "white": accuracy_of(accuracy[chess.WHITE]),
        "black": accuracy_of(accuracy[chess.BLACK]),
    }
    result_text = headers.get("Result", "*")
    if result_text == "1-0":
        outcome = "White won"
        play = "White won this game. Let's see where it was decided."
    elif result_text == "0-1":
        outcome = "Black won"
        play = "Black won this game. Let's see where it was decided."
    elif result_text == "1/2-1/2":
        outcome = "The game was drawn"
        play = "A hard-fought draw. Let's look at the key moments together."
    else:
        outcome = "The game finished"
        play = "Let's go over the game and look at the key moments together."

    summary = (
        f"Oh My Chess reviewed this game at depth {depth}. {outcome}. "
        f"Accuracy was {accuracies['white']}% for White and {accuracies['black']}% for Black."
    )
    document = build_review(
        pgn=pgn,
        summary=summary,
        summary_play=play,
        starting_fen=starting_fen,
        final_fen=board.fen(),
        accuracy=accuracies,
        ratings={
            "white": rating_of(headers, "White"),
            "black": rating_of(headers, "Black"),
        },
        opening=opening,
        result=result_of(headers, board),
        plies=plies,
    )
    return {
        "depth": depth,
        "frame": document,
        "summary": {
            "players": {
                "white": headers.get("White", "?"),
                "black": headers.get("Black", "?"),
                "result": headers.get("Result", "*"),
            },
            "accuracy": accuracies,
            "counts": {"white": counts[chess.WHITE], "black": counts[chess.BLACK]},
            "moves": rows,
        },
    }
