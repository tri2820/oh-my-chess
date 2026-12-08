"""Run with: /tmp/rvenv/bin/python modal/test_motifs.py"""

import os
import sys

sys.path.insert(0, os.path.dirname(__file__))

import chess  # noqa: E402
from build import describe_move  # noqa: E402


def run_desc(fen, uci, label, sac=0, here=None, after=None, best_uci=None, best_san="", pv=None, pv_san=None):
    b = chess.Board(fen)
    m = chess.Move.from_uci(uci)
    san = b.san(m)
    ab = b.copy()
    ab.push(m)
    return describe_move(
        board=b,
        after_board=ab,
        move=m,
        san=san,
        label=label,
        sacrifice=sac,
        phase="middlegame",
        opening={"openingName": "Italian Game"},
        here=here or {"cp": 40, "mate": None},
        after=after or {"cp": 180, "mate": None},
        best_uci=best_uci,
        best_san=best_san,
        pv=pv or [],
        pv_san=pv_san or [],
        played_wp=70.0,
    )


assert "forks" in run_desc("r3k3/8/8/1N6/8/8/8/4K3 w q - 0 1", "b5c7", "best")
assert "pins the knight on f6 to the queen on d8" in run_desc(
    "r1bqkb1r/ppp2ppp/2n1pn2/3p4/3P4/2N2N2/PPP1PPPP/R1BQKB1R w KQkq - 0 4", "c1g5", "best"
)
assert "Qxc4" in run_desc(
    "r1b1kbnr/ppp1pppp/2n5/3q4/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 4",
    "f1c4",
    "blunder",
    best_uci="e4d5",
    best_san="exd5",
    pv=["d5c4"],
    pv_san=["Qxc4"],
)
assert "leaves your knight on f3 vulnerable to Qxf3" in run_desc(
    "4k3/8/5q2/8/8/5N2/7P/4K3 w - - 0 1",
    "h2h3",
    "blunder",
    best_uci="e1f2",
    best_san="Kf2",
    pv=["f6f3"],
    pv_san=["Qxf3"],
)
assert "brilliantly sacrifices a bishop on h7, setting up Ng5+" in run_desc(
    "r1bq1rk1/ppp2ppp/2n1pn2/3p4/2PP4/2NBPN2/PP3PPP/R1BQK2R w KQ - 0 7",
    "d3h7",
    "brilliant",
    sac=200,
    pv=["g8h7", "f3g5"],
    pv_san=["Kxh7", "Ng5+"],
)
assert "misses checkmate in 1 starting with Rd8#" in run_desc(
    "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1",
    "g1f1",
    "miss",
    here={"cp": 1000, "mate": 1},
    after={"cp": 300, "mate": None},
    best_uci="d1d8",
    best_san="Rd8#",
)
print("motifs ok")
