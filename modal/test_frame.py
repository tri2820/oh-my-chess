"""Validate the review document against chess.com's own proto descriptors.

The builder produces plain JSON, which is what their page decodes. This test
parses that JSON into the real ``ceac.v2.GameReviewResponse`` message, so a
mistyped field or enum name fails here instead of silently emptying their UI.
"""

import pathlib
import sys

from google.protobuf import descriptor_pb2, descriptor_pool, json_format, message_factory

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import frame  # noqa: E402
import proto  # noqa: E402


def game_review_class():
    bundle = descriptor_pb2.FileDescriptorSet()
    bundle.ParseFromString((pathlib.Path(__file__).parent / "descriptors.bin").read_bytes())
    pool = descriptor_pool.DescriptorPool()
    for descriptor in bundle.file:
        pool.Add(descriptor)
    return message_factory.GetMessageClass(
        pool.FindMessageTypeByName("chesscom.ceac.v2.GameReviewResponse")
    )


def sample(**overrides):
    args = dict(
        pgn='[White "A"]\n[Black "B"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 *',
        starting_fen="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        final_fen="r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4",
        summary="Reviewed by Oh My Chess.",
        summary_play="Let's look at the key moments together.",
        accuracy={"white": 87.5, "black": 71.2},
        ratings={"white": 1500, "black": 1450},
        opening={
            "openingName": "Italian Game",
            "ecoCode": "C50",
            "url": "Italian-Game",
        },
        result={"result": "RESULT_WHITE_WIN", "resultType": "RESULT_TYPE_CHECKMATE"},
        plies=[
            {
                "ply": 1,
                "uci": "e2e4",
                "san": "e4",
                "color": "white",
                "label": "book",
                "cp": 30,
                "mate": None,
                "depth": 16,
                "key": False,
                "best": None,
                "phase": "opening",
                "accuracy": 100.0,
                "tactic": False,
                "pv": ["e7e5", "g1f3", "b8c6"],
                "pv_san": ["e5", "Nf3", "Nc6"],
            },
            {
                "ply": 2,
                "uci": "e7e5",
                "san": "e5",
                "color": "black",
                "label": "excellent",
                "cp": 45,
                "mate": None,
                "depth": 16,
                "key": False,
                "best": {
                    "uci": "c7c5",
                    "cp": 20,
                    "mate": None,
                    "depth": 16,
                    "san": "c5",
                    "pv": ["c7c5", "g1f3"],
                    "pv_san": ["c5", "Nf3"],
                },
                "phase": "opening",
                "accuracy": 95.0,
                "tactic": False,
                "pv": ["g1f3", "b8c6"],
                "pv_san": ["Nf3", "Nc6"],
            },
            {
                "ply": 3,
                "uci": "g1f3",
                "san": "Nf3",
                "color": "white",
                "label": "brilliant",
                "cp": 45,
                "mate": None,
                "depth": 16,
                "key": True,
                "best": None,
                "phase": "opening",
                "accuracy": 100.0,
                "tactic": False,
                "pv": ["b8c6", "f1c4"],
                "pv_san": ["Nc6", "Bc4"],
            },
            {
                "ply": 4,
                "uci": "b8c6",
                "san": "Nc6",
                "color": "black",
                "label": "good",
                "cp": 60,
                "mate": None,
                "depth": 16,
                "key": False,
                "best": {
                    "uci": "g8f6",
                    "cp": 30,
                    "mate": None,
                    "depth": 16,
                    "san": "Nf6",
                    "pv": ["g8f6", "f1c4"],
                    "pv_san": ["Nf6", "Bc4"],
                },
                "phase": "opening",
                "accuracy": 90.0,
                "tactic": False,
                "pv": ["f1c4", "g8f6"],
                "pv_san": ["Bc4", "Nf6"],
            },
            {
                "ply": 5,
                "uci": "f1c4",
                "san": "Bc4",
                "color": "white",
                "label": "inaccuracy",
                "cp": 10,
                "mate": None,
                "depth": 16,
                "key": False,
                "best": {
                    "uci": "f1b5",
                    "cp": 60,
                    "mate": None,
                    "depth": 16,
                    "san": "Bb5",
                    "pv": ["f1b5", "g8f6"],
                    "pv_san": ["Bb5", "Nf6"],
                },
                "phase": "opening",
                "accuracy": 70.0,
                "tactic": False,
                "pv": ["g8f6", "d2d3"],
                "pv_san": ["Nf6", "d3"],
            },
            {
                "ply": 6,
                "uci": "g8f6",
                "san": "Nf6",
                "color": "black",
                "label": "blunder",
                "cp": 180,
                "mate": None,
                "depth": 16,
                "key": True,
                "best": {
                    "uci": "f8c5",
                    "cp": 20,
                    "mate": None,
                    "depth": 16,
                    "san": "Bc5",
                    "pv": ["f8c5", "d2d3"],
                    "pv_san": ["Bc5", "d3"],
                },
                "phase": "opening",
                "accuracy": 30.0,
                "tactic": False,
                "pv": ["d2d3", "f8c5"],
                "pv_san": ["d3", "Bc5"],
            },
        ],
    )
    args.update(overrides)
    return frame.build_review(**args)


def difference(move) -> float:
    """The client's a0e, in pawns, from the parsed message."""
    if not move.HasField("best_alternative_move"):
        return 0.0
    played = move.played_move.score.score.score_centipawns_white
    best = move.best_alternative_move.score.score.score_centipawns_white
    return (best - played) / 100 if move.moved_color == 1 else (played - best) / 100


def test_parses_into_their_message():
    Review = game_review_class()
    message = json_format.ParseDict(sample(), Review())
    review = message.success.game_review

    assert abs(review.highlights.accuracy.white - 87.5) < 1e-4
    assert abs(review.highlights.accuracy.black - 71.2) < 1e-4
    assert review.highlights.game_summary == "Reviewed by Oh My Chess."
    assert review.highlights.game_summary_play.startswith("Let's look")
    assert review.highlights.game_summary_coach_emotion in range(1, 9)
    assert len(review.review.played_moves) == 6
    assert len(review.eval_graph.eval_graph_ticks) == 6

    # Ticks carry the same score and classification their graph and move list read.
    for tick, move in zip(review.eval_graph.eval_graph_ticks, review.review.played_moves):
        assert tick.move_score == move.played_move.score
        assert tick.move_classification == move.played_move.move_classification
        assert tick.is_key_moment == move.is_key_moment

    first = review.review.played_moves[0]
    assert getattr(first.played_move.move, "from") == 13  # SQUARE_E2
    assert first.played_move.move.to == 29  # SQUARE_E4
    assert first.played_move.move_classification == 1  # BOOK
    assert first.played_move.score.score.score_centipawns_white == 30
    assert first.played_move.score.depth == 16
    assert first.played_move.speech.sentences[0].sentence_fragments[0].fragment
    assert first.played_move.show_moves_buttons[0].moves_to_show
    assert first.explain_line
    assert len(first.explain_line) > 1
    assert first.explain_line[1].moved_color == 2  # BLACK
    assert difference(first) == 0.0

    second = review.review.played_moves[1]
    assert second.played_move.move_classification == 5  # EXCELLENT
    assert second.best_alternative_move.score.score.score_centipawns_white == 20
    assert getattr(second.best_alternative_move.move, "from") == 51  # SQUARE_C7
    assert second.best_alternative_move.move.to == 35  # SQUARE_C5
    assert difference(second) == 0.25
    assert second.best_alternative_explain_line
    assert (
        second.best_alternative_explain_line[0].played_move.move
        == second.best_alternative_move.move
    )
    fragment = second.played_move.speech.sentences[0].sentence_fragments[0]
    assert fragment.arrows_and_squares.arrows
    assert fragment.arrows_and_squares.squares
    assert {a.color for a in second.played_move.board_markings.arrows} == {4}
    assert second.best_alternative_move.move_classification == 4  # BEST
    assert second.best_alternative_move.speech.sentences[0].sentence_fragments[0].fragment
    assert second.best_alternative_move.show_moves_buttons[0].moves_to_show
    assert second.best_alternative_move.board_markings.arrows
    assert second.best_alternative_move.show_moves_buttons[0].show_text

    third = review.review.played_moves[2]
    assert third.played_move.move_classification == 2  # BRILLIANT
    assert third.is_key_moment is True
    assert third.coach_emotion == 4  # IMPRESSED
    assert not third.HasField("best_alternative_move")
    assert difference(third) == 0.0
    assert {a.color for a in third.played_move.board_markings.arrows} == {3}

    sixth = review.review.played_moves[5]
    assert sixth.played_move.move_classification == 9  # BLUNDER
    assert sixth.is_key_moment is True
    assert sixth.coach_emotion == 5  # SHOCKED
    assert difference(sixth) == 1.6
    assert {a.color for a in sixth.played_move.board_markings.arrows} == {1, 4}
    assert all(move.coach_emotion in range(1, 9) for move in review.review.played_moves)
    assert all(move.moved_color in (1, 2) for move in review.review.played_moves)
    for move in review.review.played_moves:
        assert difference(move) >= 0
        if move.played_move.move_classification in {1, 2, 3, 4, 11}:
            assert not move.HasField("best_alternative_move")
    assert any(difference(move) > 0 for move in review.review.played_moves)

    tallies = {t.move_classification: t.tally for t in review.highlights.classification_tallies.white}
    assert tallies[1] == 1  # book
    assert tallies[2] == 1  # brilliant
    assert sum(tally.tally for tally in review.highlights.classification_tallies.black) == 3

    white_card = review.highlights.report_card.white
    assert white_card.effective_rating == 1500
    assert white_card.game_rating_v2 > 0
    assert len(white_card.reports_by_phase) == 3
    assert {report.phase for report in white_card.reports_by_phase} == {1, 2, 3}
    assert len(white_card.reports_by_category) == 4
    assert {report.category for report in white_card.reports_by_category} == {100, 101, 102, 103}
    assert all(report.performance != 0 for report in white_card.reports_by_category)
    assert all(0 <= report.accuracy <= 100 for report in white_card.reports_by_phase)
    assert all(report.new_rating > 0 for report in white_card.reports_by_category)
    assert review.highlights.report_card.speech
    assert review.highlights.report_card.black.effective_rating == 1450

    takeaways = review.highlights.takeaways.takeaways
    assert takeaways
    for takeaway in takeaways:
        assert takeaway.category in {100, 101, 102, 103}
        assert takeaway.classification in {1, 2, 3, 4}
        assert takeaway.performance in {1, 2}
        assert takeaway.speech
        assert takeaway.example.stat
        assert takeaway.example.outcome in (1, 2)
        assert 1 <= takeaway.example.ply <= 6
        assert takeaway.example.san

    assert review.metadata.annotated_pgn.startswith('[White "A"]')
    assert review.opening.opening_name == "Italian Game"
    assert review.opening.eco_code == "C50"
    assert review.opening.url == "Italian-Game"
    assert review.result.result == 1  # RESULT_WHITE_WIN
    assert review.result.result_type == 1  # RESULT_TYPE_CHECKMATE


def test_serializes_with_their_descriptors():
    Review = game_review_class()
    encoded = proto.to_bytes(sample())
    message = Review()
    message.ParseFromString(encoded)
    review = message.success.game_review
    assert review.review.played_moves[2].is_key_moment is True
    assert review.highlights.report_card.white.game_rating_v2 > 0
    assert review.highlights.takeaways.takeaways


def test_without_opening_or_ratings():
    Review = game_review_class()
    message = json_format.ParseDict(
        sample(opening=None, ratings={"white": 0, "black": 0}), Review()
    )
    review = message.success.game_review
    assert not review.HasField("opening")
    assert review.highlights.report_card.white.effective_rating == 0
    assert review.highlights.report_card.white.game_rating_v2 > 0
    assert review.highlights.report_card.white.reports_by_category


def test_best_alternative_is_omitted_on_best_moves():
    Review = game_review_class()
    doc = frame.build_review(
        pgn="",
        starting_fen="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        final_fen="rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
        summary="Reviewed by Oh My Chess.",
        accuracy={"white": 100.0, "black": 100.0},
        ratings={"white": 1500, "black": 1500},
        opening=None,
        plies=[
            {
                "uci": "e2e4",
                "san": "e4",
                "color": "white",
                "label": "best",
                "cp": 30,
                "mate": None,
                "depth": 16,
                "key": False,
                "best": {
                    "uci": "e2e4",
                    "cp": 30,
                    "mate": None,
                    "depth": 16,
                    "san": "e4",
                    "pv": ["e2e4"],
                    "pv_san": ["e4"],
                },
                "phase": "opening",
                "accuracy": 100.0,
                "tactic": False,
                "pv": [],
                "pv_san": [],
            }
        ],
    )
    message = json_format.ParseDict(doc, Review())
    move = message.success.game_review.review.played_moves[0]
    assert not move.HasField("best_alternative_move")
    assert not move.played_move.HasField("board_markings")
    fragment = move.played_move.speech.sentences[0].sentence_fragments[0]
    assert not fragment.HasField("arrows_and_squares")
    assert difference(move) == 0.0


def test_promotion_and_mate():
    Review = game_review_class()
    doc = frame.build_review(
        pgn="",
        starting_fen="8/P7/8/8/8/8/8/K6k w - - 0 1",
        final_fen="Q7/8/8/8/8/8/8/K6k b - - 0 1",
        summary="Reviewed by Oh My Chess.",
        accuracy={"white": 100.0, "black": 100.0},
        ratings={"white": 2000, "black": 2000},
        opening=None,
        plies=[
            {
                "uci": "a7a8q",
                "san": "a8=Q",
                "color": "white",
                "label": "best",
                "cp": None,
                "mate": 3,
                "depth": 12,
                "key": True,
                "best": None,
                "phase": "endgame",
                "accuracy": 100.0,
                "tactic": True,
                "pv": [],
                "pv_san": [],
            }
        ],
    )
    message = json_format.ParseDict(doc, Review())
    move = message.success.game_review.review.played_moves[0].played_move
    assert move.move.promotion_piece_type == 4  # PROMOTION_PIECE_TYPE_QUEEN
    assert move.score.score.mate_in_white == 3

    card = message.success.game_review.highlights.report_card.white
    endgame = [report for report in card.reports_by_phase if report.phase == 3]
    assert endgame and endgame[0].accuracy == 100.0
    categories = {report.category for report in card.reports_by_category}
    assert categories == {100, 101, 102, 103}


if __name__ == "__main__":
    test_parses_into_their_message()
    test_serializes_with_their_descriptors()
    test_without_opening_or_ratings()
    test_best_alternative_is_omitted_on_best_moves()
    test_promotion_and_mate()
    print("frame ok")
