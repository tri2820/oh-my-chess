"""Turn engine numbers into chess.com style labels.

Pure functions, no chess dependency, so this can be tested without an engine.
The thresholds are the community approximation of chess.com's review, not their
code: expect it to disagree on close calls.
"""

import math

# chess.com's label set, worst to best in the order we report them.
LABELS = [
    "brilliant",
    "great",
    "best",
    "excellent",
    "good",
    "inaccuracy",
    "mistake",
    "miss",
    "blunder",
]


def win_percent(cp: float) -> float:
    """White's winning chances from a centipawn score (Lichess's model)."""
    cp = max(-2000.0, min(2000.0, cp))
    return 50 + 50 * (2 / (1 + math.exp(-0.00368208 * cp)) - 1)


def score_to_win_percent(cp: float | None, mate: int | None) -> float:
    if mate is not None:
        return 100.0 if mate > 0 else 0.0
    return win_percent(float(cp or 0))


def move_accuracy(before: float, after: float) -> float:
    """Lichess's per move accuracy from the win percent the mover had vs kept."""
    drop = max(0.0, before - after)
    accuracy = 103.1668 * math.exp(-0.04354 * drop) - 3.1669
    return round(max(0.0, min(100.0, accuracy)), 2)


def accuracy_of(accuracies: list[float]) -> float:
    if not accuracies:
        return 0.0
    return round(sum(accuracies) / len(accuracies), 1)


def classify(
    *,
    best_wp: float,
    played_wp: float,
    is_best: bool,
    is_only_move: bool,
    sacrifice: int,
    best_is_mate: bool,
    played_is_mate: bool,
) -> str:
    loss = max(0.0, best_wp - played_wp)

    if is_best:
        # A sacrifice has to hand over real material and still be winning.
        if sacrifice >= 200 and best_wp >= 60:
            return "brilliant"
        if is_only_move:
            return "great"
        return "best"

    if best_is_mate and not played_is_mate and played_wp >= 40:
        return "miss"
    if loss <= 2:
        return "excellent"
    if loss <= 5:
        return "good"
    if loss <= 10:
        return "inaccuracy"
    if loss <= 20:
        return "mistake"
    return "blunder"
