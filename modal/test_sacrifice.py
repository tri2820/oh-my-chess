"""Run with: /tmp/rvenv/bin/python modal/test_sacrifice.py (or any python with python-chess)"""

import os
import sys

sys.path.insert(0, os.path.dirname(__file__))

import chess  # noqa: E402
from build import material_given, static_exchange_gain  # noqa: E402

# 1. Normal equal Knight trade (Nxe5 where enemy pawn recaptures dxe5): must be 0 (not a sacrifice)
b = chess.Board("rnbqkb1r/ppp2ppp/3p4/4n3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 4")
assert material_given(b, chess.Move.from_uci("f3e5")) == 0

# 2. Safe defended outpost (Nd5 attacked by Black Nf6, defended by White Bg2): must be 0
b = chess.Board("4k3/8/5n2/8/8/2N5/6B1/4K3 w - - 0 1")
assert material_given(b, chess.Move.from_uci("c3d5")) == 0

# 3. Defended Rook sacrifice (Rxf6 taking f6 pawn, attacked by Black g7 pawn, guarded by White Bd4):
# gxf6 wins Rook (+500), Bxf6 takes pawn (-100) => SEE = 400; minus captured f6 pawn (100) = 300
b = chess.Board("4k3/6p1/5p2/8/3B4/8/8/4KR2 w - - 0 1")
assert material_given(b, chess.Move.from_uci("f1f6")) == 300

# 4. Defended Exchange sacrifice (Rxc6 taking Knight 300, attacked by Black b7 pawn, guarded by White Bg2):
# bxc6 (+500), Bxc6 (-100) => SEE = 400; minus captured Knight (300) = 100;
# unguarded Rxc6: SEE = 500; minus captured Knight (300) = 200
b = chess.Board("4k3/1p6/2n5/8/8/8/6B1/2R1K3 w - - 0 1")
assert material_given(b, chess.Move.from_uci("c1c6")) == 100
b_unguarded = chess.Board("4k3/1p6/2n5/8/8/8/8/2R1K3 w - - 0 1")
assert material_given(b_unguarded, chess.Move.from_uci("c1c6")) == 200

# 5. Greek gift sacrifice Bxh7+! (captures h7 pawn 100, Kxh7 takes Bishop 300 => net 200)
b = chess.Board("r1bq1rk1/ppp2ppp/2n1pn2/3p4/2PP4/2NBPN2/PP3PPP/R1BQK2R w KQ - 0 7")
assert material_given(b, chess.Move.from_uci("d3h7")) == 200

# 6. Morphy Opera Game Qb8+!! (undefended Queen sacrifice giving check => 900)
b = chess.Board("4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 0 16")
assert material_given(b, chess.Move.from_uci("b3b8")) == 900

# 7. Voluntarily leaving ANOTHER piece hanging (Nc3 can retreat safely to b1, but White plays Bc4!!
# leaving Nc3 to bxc3 (+300) dxc3 (-100) => net 200; or 300 when Nc3 is unguarded)
b = chess.Board("r1bqkbnr/p2ppppp/2n5/8/1p2P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 4")
assert material_given(b, chess.Move.from_uci("f1c4")) == 200
b_unguarded_n = chess.Board("r1bqkbnr/p2ppppp/2n5/8/1p2P3/2N5/P1P2PPP/R1BQKBNR w KQkq - 0 4")
assert material_given(b_unguarded_n, chess.Move.from_uci("f1c4")) == 300

# 8. Inescapable fork (Black Nc2+ forks Ke1 and Ra1; Ke2 loses Ra1 involuntarily => must be 0, not Brilliant)
b = chess.Board("4k3/8/8/8/8/8/2n5/R3K3 w - - 0 1")
assert material_given(b, chess.Move.from_uci("e1e2")) == 0

print("sacrifice ok")
