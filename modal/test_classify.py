"""Run with: python3 modal/test_classify.py"""

import os
import sys

sys.path.insert(0, os.path.dirname(__file__))

from classify import (  # noqa: E402
    LABELS,
    accuracy_of,
    classify,
    game_rating,
    move_accuracy,
    score_to_win_percent,
)
import frame  # noqa: E402


def call(**over):
    base = dict(
        best_wp=70.0,
        played_wp=70.0,
        is_best=True,
        is_only_move=False,
        sacrifice=0,
        best_is_mate=False,
        played_is_mate=False,
    )
    base.update(over)
    return classify(**base)


assert round(score_to_win_percent(0, 1), 1) == 100.0
assert round(score_to_win_percent(0, -1), 1) == 0.0
assert round(score_to_win_percent(100, None), 1) == 59.1
assert round(score_to_win_percent(-100, None), 1) == 40.9

assert round(move_accuracy(50, 50), 1) == 100.0
assert move_accuracy(70, 40) < 30
assert move_accuracy(40, 70) == 100.0  # never punish the mover for the opponent blundering
assert accuracy_of([]) == 0.0
assert accuracy_of([100.0, 50.0]) == 75.0

assert game_rating(50) == 1200
assert game_rating(90) == 2000
assert game_rating(0) == 200
assert game_rating(100) == 2200

# Every label we can return must map to a real proto enum and a tally row.
assert "forced" in LABELS
assert set(LABELS) <= set(frame.CLASSIFICATION)
assert set(frame.TALLY_ORDER) <= set(frame.CLASSIFICATION)
assert frame.CLASSIFICATION["forced"] == "MOVE_CLASSIFICATION_FORCED"

assert call() == "best"
assert call(is_forced=True) == "forced"  # one legal move is forced before any best label
assert call(is_only_move=True) == "great"
assert call(sacrifice=250) == "brilliant"
assert call(sacrifice=150) == "best"  # a pawn or an even trade is not brilliant
assert call(sacrifice=250, best_wp=40, played_wp=40) == "best"  # a sacrifice in a lost position is not brilliant
assert call(sacrifice=300, is_best=False, best_wp=75.0, played_wp=73.5) == "brilliant"  # nearly-best sacrifice (<=2% loss) is brilliant
assert call(sacrifice=300, already_winning=True) == "best"  # not brilliant when 2nd-best move was already >=92% winning
assert call(is_best=False, played_wp=69) == "excellent"  # lost 1 win percent
assert call(is_best=False, played_wp=66) == "good"  # lost 4
assert call(is_best=False, played_wp=62) == "inaccuracy"  # lost 8
assert call(is_best=False, played_wp=55) == "mistake"  # lost 15
assert call(is_best=False, played_wp=20) == "blunder"  # lost 50
assert call(is_best=False, best_is_mate=True, played_wp=60) == "miss"
assert call(is_best=False, best_is_mate=True, played_wp=10) == "blunder"
print("classify ok")
