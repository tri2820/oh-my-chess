"""Build the review document chess.com's review page renders.

Their page asks for a review, gets a ``ceac.v2.GameReviewResponse`` as proto3
JSON, and draws everything from it. We build that document from our own engine
output, so their UI shows our numbers.

Field names and enum values come from the descriptors compiled into their
bundle, not from guesses. ``modal/test_frame.py`` parses the result back into
the real message, so a typo fails the test instead of failing in the browser.
"""

from classify import game_rating

CLASSIFICATION = {
    "book": "MOVE_CLASSIFICATION_BOOK",
    "brilliant": "MOVE_CLASSIFICATION_BRILLIANT",
    "great": "MOVE_CLASSIFICATION_GREAT_FIND",
    "best": "MOVE_CLASSIFICATION_BEST",
    "excellent": "MOVE_CLASSIFICATION_EXCELLENT",
    "good": "MOVE_CLASSIFICATION_GOOD",
    "inaccuracy": "MOVE_CLASSIFICATION_INACCURACY",
    "mistake": "MOVE_CLASSIFICATION_MISTAKE",
    "miss": "MOVE_CLASSIFICATION_MISSED",
    "blunder": "MOVE_CLASSIFICATION_BLUNDER",
    "forced": "MOVE_CLASSIFICATION_FORCED",
}

# Every label their tally panel knows, in the order it draws them.
TALLY_ORDER = [
    "book",
    "brilliant",
    "great",
    "best",
    "excellent",
    "good",
    "inaccuracy",
    "mistake",
    "miss",
    "blunder",
    "forced",
]

PHASE_ENUM = {
    "opening": "GAME_PHASE_OPENING",
    "middlegame": "GAME_PHASE_MIDDLEGAME",
    "endgame": "GAME_PHASE_ENDGAME",
}
PHASE_ORDER = ["opening", "middlegame", "endgame"]

CATEGORY_ORDER = ["opening", "tactics", "strategy", "endgame"]
CATEGORY_STATS = {
    "opening": "ADVANCED_STAT_TYPE_OPENING_CATEGORY",
    "tactics": "ADVANCED_STAT_TYPE_TACTICS_CATEGORY",
    "strategy": "ADVANCED_STAT_TYPE_STRATEGY_CATEGORY",
    "endgame": "ADVANCED_STAT_TYPE_ENDGAME_CATEGORY",
}
CATEGORY_GOOD_STAT = {
    "opening": "ADVANCED_STAT_TYPE_OPENING_ACCURACY",
    "tactics": "ADVANCED_STAT_TYPE_FOUND_ALL_TACTICS",
    "strategy": "ADVANCED_STAT_TYPE_STRATEGIC_ACCURACY",
    "endgame": "ADVANCED_STAT_TYPE_ENDGAME_ACCURACY",
}
CATEGORY_BAD_STAT = {
    "opening": "ADVANCED_STAT_TYPE_OPENING_MISTAKES",
    "tactics": "ADVANCED_STAT_TYPE_ALLOWED_ALL_TACTICS",
    "strategy": "ADVANCED_STAT_TYPE_BAD_PIECE_ACTIVITY",
    "endgame": "ADVANCED_STAT_TYPE_ENDGAME_ACCURACY",
}
CATEGORY_SPEECH = {
    "opening": {
        True: "You handled the opening well. Keep developing your pieces and fighting for the center.",
        False: "You made some mistakes in the opening. Put pawns in the center, then develop your pieces to get off to a strong start.",
    },
    "tactics": {
        True: "You found the tactical chances when they appeared. Keep checking captures, checks and forks.",
        False: "You missed a few tactical chances. Slow down and check for captures, checks and forks before you move.",
    },
    "strategy": {
        True: "You kept your pieces active and your pawn structure healthy. That is a strong foundation.",
        False: "Your pieces did not always work together. Try to improve your worst piece and keep your pawn structure solid.",
    },
    "endgame": {
        True: "Nice job playing accurately in the endgame. That is one of the best parts of your game.",
        False: "The endgame was tricky. Activate your king and push your passed pawns with care.",
    },
}

# The sample review leaves the alternative off best, great and book moves. The
# client then computes difference = 0, which is what the eval graph expects.
NO_BEST_ALTERNATIVE = {"book", "brilliant", "great", "best", "forced"}
BAD_LABELS = {"inaccuracy", "mistake", "miss", "blunder"}
SEVERE_LABELS = {"mistake", "miss", "blunder"}

EMOTION = {
    "book": "COACH_EMOTION_IDLE",
    "brilliant": "COACH_EMOTION_IMPRESSED",
    "great": "COACH_EMOTION_IMPRESSED",
    "best": "COACH_EMOTION_HAPPY",
    "excellent": "COACH_EMOTION_HAPPY",
    "good": "COACH_EMOTION_HAPPY",
    "inaccuracy": "COACH_EMOTION_THINKING",
    "mistake": "COACH_EMOTION_CONCERNED",
    "miss": "COACH_EMOTION_SURPRISED",
    "blunder": "COACH_EMOTION_SHOCKED",
    "forced": "COACH_EMOTION_THINKING",
}


def square(name: str) -> str:
    """'e4' -> 'SQUARE_E4'."""
    return "SQUARE_" + name.upper()


def move_json(uci: str) -> dict:
    out = {"from": square(uci[0:2]), "to": square(uci[2:4])}
    if len(uci) > 4:
        out["promotionPieceType"] = {
            "q": "PROMOTION_PIECE_TYPE_QUEEN",
            "r": "PROMOTION_PIECE_TYPE_ROOK",
            "b": "PROMOTION_PIECE_TYPE_BISHOP",
            "n": "PROMOTION_PIECE_TYPE_KNIGHT",
        }[uci[4]]
    return out


def arrow_json(uci: str) -> dict:
    """A board arrow: their Arrow message only has from and to."""
    return {"from": square(uci[0:2]), "to": square(uci[2:4])}


def score_json(cp: int | None, mate: int | None) -> dict:
    """One evaluation, white's point of view, as their Score message."""
    if mate is not None:
        return {"mateInWhite": mate} if mate > 0 else {"mateInBlack": abs(mate)}
    return {"scoreCentipawnsWhite": int(cp or 0)}


def eval_json(cp: int | None, mate: int | None, depth: int) -> dict:
    return {"score": score_json(cp, mate), "depth": depth, "engine": "ENGINE_SF16_NNUE"}


def _color_enum(color: str) -> str:
    return "COLOR_WHITE" if color == "white" else "COLOR_BLACK"


def _flip(color: str) -> str:
    return "black" if color == "white" else "white"


def _normalize_plies(plies: list[dict]) -> list[dict]:
    """Fill the fields older callers and short games may leave out."""
    out = []
    for index, raw in enumerate(plies):
        ply = dict(raw)
        if not ply.get("san"):
            ply["san"] = ply.get("uci", "")
        if not ply.get("phase"):
            ply["phase"] = "opening" if index < 20 else "middlegame"
        if ply.get("accuracy") is None:
            ply["accuracy"] = 0.0
        if ply.get("best") is None:
            ply["best"] = None
        if ply.get("pv") is None:
            ply["pv"] = []
        if ply.get("pv_san") is None:
            ply["pv_san"] = []
        ply.setdefault("key", False)
        ply.setdefault("tactic", False)
        ply.setdefault("ply", index + 1)
        out.append(ply)
    return out


def _line(ply: dict) -> list[str]:
    return [ply["uci"]] + [uci for uci in (ply.get("pv") or []) if uci]


def _effective_best(ply: dict) -> dict | None:
    best = ply.get("best")
    if ply["label"] in NO_BEST_ALTERNATIVE:
        return None
    return best or None


def _best_line(best: dict) -> list[str]:
    line = [uci for uci in (best.get("pv") or []) if uci]
    if not line or line[0] != best["uci"]:
        line = [best["uci"]] + line
    return line[:5]


def speech_json(text: str, arrows: list[str] | None = None, squares: list[str] | None = None) -> dict:
    fragment: dict = {"fragment": text}
    data = {}
    if arrows:
        data["arrows"] = [arrow_json(uci) for uci in arrows if len(uci) >= 4]
    if squares:
        data["squares"] = [square(name) for name in squares if len(name) == 2]
    if data:
        fragment["arrowsAndSquares"] = data
    return {"sentences": [{"sentenceFragments": [fragment]}]}


def _played_speech(ply: dict) -> dict:
    san = ply.get("san") or ply["uci"]
    label = ply["label"]
    best = _effective_best(ply) or {}
    best_san = best.get("san") or best.get("uci")

    custom = (ply.get("speech") or "").strip()
    if custom:
        arrows = []
        squares = []
        if label in BAD_LABELS or ply.get("key"):
            arrows.append(ply["uci"])
            squares.extend([ply["uci"][0:2], ply["uci"][2:4]])
        if best.get("uci"):
            arrows.append(best["uci"])
            squares.append(best["uci"][2:4])
        return speech_json(custom, arrows, squares)

    text = {
        "book": f"{san} is a standard opening move.",
        "brilliant": f"{san} is a brilliant move, giving up material for a strong attack.",
        "great": f"{san} is a great find, the only move that keeps the advantage.",
        "best": f"{san} is the best move.",
        "excellent": f"{san} is an excellent move.",
        "good": f"{san} is a good move.",
        "inaccuracy": f"{san} is a small inaccuracy.",
        "mistake": f"{san} is a mistake.",
        "miss": f"{san} misses a winning chance.",
        "blunder": f"{san} is a blunder.",
        "forced": f"{san} is forced, the only legal move.",
    }.get(label, f"{san} is a reasonable move.")
    if best_san:
        text += f" {best_san} was the better choice."

    arrows = []
    squares = []
    if label in BAD_LABELS or ply.get("key"):
        arrows.append(ply["uci"])
        squares.extend([ply["uci"][0:2], ply["uci"][2:4]])
    if best.get("uci"):
        arrows.append(best["uci"])
        squares.append(best["uci"][2:4])
    return speech_json(text, arrows, squares)


def _best_speech(best: dict) -> dict:
    san = best.get("san") or best["uci"]
    return speech_json(
        f"{san} was the best move.",
        [best["uci"]],
        [best["uci"][0:2], best["uci"][2:4]],
    )


def _board_markings(ply: dict, best: dict | None = None) -> dict | None:
    arrows: list[dict] = []
    squares: list[dict] = []
    label = ply["label"]

    if ply.get("key"):
        color = "MARKING_COLOR_RED" if label in BAD_LABELS else "MARKING_COLOR_GREEN"
        arrows.append({"arrow": arrow_json(ply["uci"]), "color": color})
        squares.append({"square": square(ply["uci"][0:2]), "color": color})
        squares.append({"square": square(ply["uci"][2:4]), "color": color})

    if best and best.get("uci"):
        arrows.append({"arrow": arrow_json(best["uci"]), "color": "MARKING_COLOR_ORANGE"})
        squares.append({"square": square(best["uci"][2:4]), "color": "MARKING_COLOR_ORANGE"})

    if not arrows and not squares:
        return None
    return {"arrows": arrows, "squares": squares}


def _show_moves(line: list[str]) -> list[dict]:
    return [
        {
            "movesToShow": [move_json(uci) for uci in line],
            "showText": "Show Follow-Up",
            "hideText": "Hide Follow-Up",
        }
    ]


def _line_entry(uci: str, color: str, san: str) -> dict:
    return {
        "isKeyMoment": False,
        "playedMove": {
            "move": move_json(uci),
            "moveClassification": "MOVE_CLASSIFICATION_BEST",
            "speech": speech_json(f"The line continues with {san}."),
        },
        "movedColor": _color_enum(color),
    }


def _played_entry(ply: dict) -> dict:
    return {
        "isKeyMoment": bool(ply.get("key")),
        "playedMove": {
            "move": move_json(ply["uci"]),
            "moveClassification": CLASSIFICATION[ply["label"]],
            "score": eval_json(ply.get("cp"), ply.get("mate"), int(ply.get("depth") or 0)),
            "speech": _played_speech(ply),
        },
        "movedColor": _color_enum(ply["color"]),
    }


def _best_entry(ply: dict, best: dict) -> dict:
    return {
        "isKeyMoment": False,
        "playedMove": {
            "move": move_json(best["uci"]),
            "moveClassification": "MOVE_CLASSIFICATION_BEST",
            "score": eval_json(
                best.get("cp"),
                best.get("mate"),
                int(best.get("depth") or ply.get("depth") or 0),
            ),
            "speech": _best_speech(best),
        },
        "movedColor": _color_enum(ply["color"]),
    }


def _played_move(ply: dict) -> dict:
    played = {
        "move": move_json(ply["uci"]),
        "moveClassification": CLASSIFICATION[ply["label"]],
        "score": eval_json(ply.get("cp"), ply.get("mate"), int(ply.get("depth") or 0)),
        "speech": _played_speech(ply),
        "showMovesButtons": _show_moves(_line(ply)),
    }
    markings = _board_markings(ply, _effective_best(ply))
    if markings:
        played["boardMarkings"] = markings
    return played


def _best_move(ply: dict, best: dict) -> dict:
    line = _best_line(best)
    move = {
        "move": move_json(best["uci"]),
        "moveClassification": "MOVE_CLASSIFICATION_BEST",
        "score": eval_json(
            best.get("cp"),
            best.get("mate"),
            int(best.get("depth") or ply.get("depth") or 0),
        ),
        "speech": _best_speech(best),
        "showMovesButtons": _show_moves(line),
    }
    markings = _board_markings(
        {"uci": best["uci"], "label": "best", "key": True},
    )
    if markings:
        move["boardMarkings"] = markings
    return move


def _explain_line(ply: dict) -> list[dict]:
    entries = [_played_entry(ply)]
    color = _flip(ply["color"])
    for index, uci in enumerate(ply.get("pv") or []):
        sans = ply.get("pv_san") or []
        san = sans[index] if index < len(sans) else uci
        entries.append(_line_entry(uci, color, san))
        color = _flip(color)
    return entries


def _best_explain_line(ply: dict, best: dict) -> list[dict]:
    entries = [_best_entry(ply, best)]
    color = _flip(ply["color"])
    line = _best_line(best)
    sans = best.get("pv_san") or []
    for index, uci in enumerate(line[1:], start=1):
        san = sans[index] if index < len(sans) else uci
        entries.append(_line_entry(uci, color, san))
        color = _flip(color)
    return entries


def _mean(values: list[float]) -> float:
    return sum(values) / len(values) if values else 0.0


def _glyph_for(moves: list[dict], accuracy: float) -> str:
    labels = {move.get("label") for move in moves}
    if "blunder" in labels:
        return CLASSIFICATION["blunder"]
    if "miss" in labels:
        return CLASSIFICATION["miss"]
    if "mistake" in labels:
        return CLASSIFICATION["mistake"]
    if "inaccuracy" in labels:
        return CLASSIFICATION["inaccuracy"]
    if accuracy >= 95:
        return CLASSIFICATION["best"]
    if accuracy >= 88:
        return CLASSIFICATION["excellent"]
    if accuracy >= 78:
        return CLASSIFICATION["good"]
    if accuracy >= 65:
        return CLASSIFICATION["inaccuracy"]
    if accuracy >= 50:
        return CLASSIFICATION["mistake"]
    return CLASSIFICATION["blunder"]


def _category_moves(moves: list[dict], category: str) -> list[dict]:
    if category == "opening":
        found = [p for p in moves if p.get("phase") == "opening"]
    elif category == "endgame":
        found = [p for p in moves if p.get("phase") == "endgame"]
    elif category == "tactics":
        found = [p for p in moves if p.get("tactic")]
    else:
        found = [
            p
            for p in moves
            if p.get("phase") == "middlegame" and not p.get("tactic")
        ]
    if found:
        return found
    if category in {"tactics", "strategy"}:
        middle = [p for p in moves if p.get("phase") == "middlegame"]
        return middle or moves
    return []


def _player_report(plies: list[dict], color: str, rating: int, accuracy: float) -> dict:
    moves = [p for p in plies if p.get("color") == color]
    estimated = game_rating(accuracy)

    phase_reports = []
    for phase in PHASE_ORDER:
        phase_moves = [p for p in moves if p.get("phase") == phase]
        if phase_moves:
            phase_accuracy = _mean([float(p.get("accuracy") or 0) for p in phase_moves])
            glyph = _glyph_for(phase_moves, phase_accuracy)
        else:
            phase_accuracy = 0.0
            glyph = "MOVE_CLASSIFICATION_UNSPECIFIED"
        phase_reports.append(
            {
                "phase": PHASE_ENUM[phase],
                "accuracy": round(phase_accuracy, 1),
                "accuracyGlyph": glyph,
            }
        )

    base_rating = int(rating or estimated or 0)
    category_reports = []
    for category in CATEGORY_ORDER:
        category_moves = _category_moves(moves, category)
        if category_moves:
            category_accuracy = _mean(
                [float(p.get("accuracy") or 0) for p in category_moves]
            )
            glyph = _glyph_for(category_moves, category_accuracy)
        else:
            category_accuracy = accuracy
            glyph = _glyph_for([], accuracy)
        report = {
            "category": CATEGORY_STATS[category],
            "performance": glyph,
        }
        if base_rating:
            change = int(round((category_accuracy - accuracy) * 2))
            report["newRating"] = max(0, base_rating + change)
            if change:
                report["ratingChange"] = change
        category_reports.append(report)

    return {
        "reportsByPhase": phase_reports,
        "reportsByCategory": category_reports,
        "effectiveRating": int(rating or 0),
        "gameRatingV2": estimated,
    }


def _report_speech(accuracy: dict, result: dict | None) -> str:
    if result and result.get("result") == "RESULT_DRAW":
        return "You had a pretty competitive game there."
    if min(accuracy.values()) >= 85:
        return "You both played a strong game there."
    if max(accuracy.values()) >= 80:
        return "You had a pretty competitive game there."
    return "There is plenty to learn from this game."


def _report_card(plies: list[dict], ratings: dict, accuracy: dict, result: dict | None) -> dict:
    return {
        "white": _player_report(
            plies, "white", int(ratings.get("white") or 0), accuracy["white"]
        ),
        "black": _player_report(
            plies, "black", int(ratings.get("black") or 0), accuracy["black"]
        ),
        "speech": _report_speech(accuracy, result),
    }


def _takeaways(plies: list[dict]) -> dict:
    takeaways = []
    for category in CATEGORY_ORDER:
        moves = _category_moves(plies, category)
        if not moves:
            continue
        category_accuracy = _mean([float(p.get("accuracy") or 0) for p in moves])
        severe = any(p.get("label") in SEVERE_LABELS for p in moves)
        good = category_accuracy >= 72 and not severe
        example = max(moves, key=lambda p: float(p.get("accuracy") or 0)) if good else min(
            moves, key=lambda p: float(p.get("accuracy") or 0)
        )
        classification = (
            "TAKEAWAY_CLASSIFICATION_BUILDING_STRENGTH"
            if good
            else (
                "TAKEAWAY_CLASSIFICATION_LEARNING_OPPORTUNITY"
                if severe
                else "TAKEAWAY_CLASSIFICATION_BE_AWARE"
            )
        )
        takeaways.append(
            {
                "category": CATEGORY_STATS[category],
                "classification": classification,
                "speech": CATEGORY_SPEECH[category][good],
                "performance": "TAKEAWAY_PERFORMANCE_GOOD"
                if good
                else "TAKEAWAY_PERFORMANCE_BAD",
                "example": {
                    "stat": CATEGORY_GOOD_STAT[category]
                    if good
                    else CATEGORY_BAD_STAT[category],
                    "outcome": "ADVANCED_STAT_EXAMPLE_OUTCOME_GOOD"
                    if good
                    else "ADVANCED_STAT_EXAMPLE_OUTCOME_BAD",
                    "ply": int(example.get("ply") or 1),
                    "san": example.get("san") or example["uci"],
                },
            }
        )
    return {"takeaways": takeaways}


def _summary_emotion(plies: list[dict], accuracy: dict) -> str:
    blunders = sum(1 for p in plies if p.get("label") == "blunder")
    if blunders >= 3:
        return "COACH_EMOTION_CONCERNED"
    if min(accuracy.values()) >= 85:
        return "COACH_EMOTION_IMPRESSED"
    if max(accuracy.values()) >= 80:
        return "COACH_EMOTION_HAPPY"
    return "COACH_EMOTION_THINKING"


def build_review(
    *,
    pgn: str,
    starting_fen: str,
    final_fen: str,
    accuracy: dict,
    ratings: dict,
    summary: str,
    opening: dict | None,
    plies: list[dict],
    summary_play: str | None = None,
    result: dict | None = None,
) -> dict:
    """Assemble the GameReviewResponse JSON.

    Each ply in ``plies`` is one half move:

        uci        the move played, e.g. "e2e4"
        color      "white" or "black"
        label      one of CLASSIFICATION's keys
        cp, mate   evaluation after the move, white's point of view
        depth      search depth behind that number
        key        True when their review should flag it as a key moment
        best       {"uci", "cp", "mate", "depth", "san", "pv", "pv_san"}
                   for the better move, or None
        san        the played move in algebraic notation
        phase      "opening", "middlegame" or "endgame"
        accuracy   this move's accuracy, 0 to 100
        tactic     True for a capture, check or promotion
        pv, pv_san the engine continuation after the played move
        ply        1-based ply number
    """
    plies = _normalize_plies(plies)
    ticks = []
    moves = []
    tallies = {"white": {}, "black": {}}

    for ply in plies:
        label = CLASSIFICATION[ply["label"]]
        color = ply["color"]
        tallies[color][ply["label"]] = tallies[color].get(ply["label"], 0) + 1

        score = eval_json(ply.get("cp"), ply.get("mate"), int(ply.get("depth") or 0))
        ticks.append(
            {
                "moveScore": score,
                "moveClassification": label,
                "isKeyMoment": bool(ply.get("key")),
            }
        )

        row = {
            "isKeyMoment": bool(ply.get("key")),
            "playedMove": _played_move(ply),
            "movedColor": _color_enum(color),
            "coachEmotion": EMOTION[ply["label"]],
            "explainLine": _explain_line(ply),
        }
        best = ply.get("best")
        if best and ply["label"] not in NO_BEST_ALTERNATIVE:
            row["bestAlternativeMove"] = _best_move(ply, best)
            row["bestAlternativeExplainLine"] = _best_explain_line(ply, best)
        moves.append(row)

    def tally_list(color: str) -> list[dict]:
        return [
            {
                "moveClassification": CLASSIFICATION[label],
                "tally": tallies[color].get(label, 0),
            }
            for label in TALLY_ORDER
        ]

    game_review = {
        "evalGraph": {"evalGraphTicks": ticks},
        "highlights": {
            "gameSummary": summary,
            "accuracy": {
                "white": float(accuracy["white"]),
                "black": float(accuracy["black"]),
            },
            "classificationTallies": {
                "white": tally_list("white"),
                "black": tally_list("black"),
            },
            "reportCard": _report_card(plies, ratings, accuracy, result),
            "takeaways": _takeaways(plies),
            "gameSummaryCoachEmotion": _summary_emotion(plies, accuracy),
            "gameSummaryPlay": summary_play or summary,
        },
        "review": {
            "gameSummary": summary,
            "startingFen": starting_fen,
            "playedMoves": moves,
            "finalFen": final_fen,
        },
        "metadata": {"annotatedPgn": pgn},
    }
    if opening:
        game_review["opening"] = opening
    if result:
        game_review["result"] = result
    return {"success": {"gameReview": game_review}}
