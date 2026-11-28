


"""pytest tests for matching.py. Run from the sim folder with:  pytest -v"""
from datetime import datetime, timedelta
from itertools import permutations

from matching import (NeedItem, SurplusItem, build_matrix, greedy_assign, greedy_match,
                      hungarian_assign, hungarian_match, random_assign, random_match,
                      total_score)
from scoring import Need, Surplus

NOW = datetime(2026, 11, 26, 12, 0, 0)

# The runbook's 2x2 example, written as rows = needs (X, Y) and columns = surpluses (A, B):
#              Surplus A   Surplus B
#   Need X        90          80
#   Need Y        85          10
TWO_BY_TWO = [[90, 80], [85, 10]]


def best_total_by_brute_force(matrix):
    """Check every possible full matching. Slow but obviously correct (small tables only)."""
    rows, cols = len(matrix), len(matrix[0])
    if rows <= cols:
        return max(sum(matrix[i][c[i]] for i in range(rows)) for c in permutations(range(cols), rows))
    return max(sum(matrix[r[j]][j] for j in range(cols)) for r in permutations(range(rows), cols))


def uses_each_side_once(pairs):
    rows = [p[0] for p in pairs]
    cols = [p[1] for p in pairs]
    return len(rows) == len(set(rows)) and len(cols) == len(set(cols))


# ---- the runbook example --------------------------------------------------------
def test_two_by_two_greedy_gives_100():
    assert total_score(greedy_assign(TWO_BY_TWO)) == 100   # X-A 90 then Y-B 10


def test_two_by_two_hungarian_gives_165():
    assert total_score(hungarian_assign(TWO_BY_TWO)) == 165   # X-B 80 and Y-A 85


# ---- hand-checkable 3x3 ------------------------------------------------------------
THREE_BY_THREE = [[9, 2, 1],
                  [8, 7, 3],
                  [1, 6, 5]]


def test_three_by_three_by_hand():
    # Greedy: 9 (row0-col0), then 7 (row1-col1), then 5 (row2-col2) = 21.
    assert greedy_assign(THREE_BY_THREE) == [(0, 0, 9), (1, 1, 7), (2, 2, 5)]
    # Checking all 6 arrangements by hand, 21 is the best, so Hungarian also gives 21.
    assert total_score(hungarian_assign(THREE_BY_THREE)) == 21


def test_random_same_seed_gives_same_result():
    assert random_assign(THREE_BY_THREE, seed=7) == random_assign(THREE_BY_THREE, seed=7)


def test_random_never_beats_hungarian():
    best = total_score(hungarian_assign(THREE_BY_THREE))
    for seed in range(20):
        assert total_score(random_assign(THREE_BY_THREE, seed)) <= best


# ---- different numbers of needs and surpluses -------------------------------------------
THREE_BY_FOUR = [[40, 55, 30, 20],
                 [60, 50, 45, 10],
                 [35, 70, 25, 65]]


def test_three_by_four_hungarian_is_optimal():
    pairs = hungarian_assign(THREE_BY_FOUR)
    assert len(pairs) == 3                      # every need gets one surplus
    assert uses_each_side_once(pairs)
    assert total_score(pairs) == best_total_by_brute_force(THREE_BY_FOUR)


def test_four_by_three_hungarian_is_optimal():
    tall = [list(row) for row in zip(*THREE_BY_FOUR)]   # flip the table: 4 needs, 3 surpluses
    pairs = hungarian_assign(tall)
    assert len(pairs) == 3
    assert total_score(pairs) == best_total_by_brute_force(tall)


# ---- impossible pairs ---------------------------------------------------------------------
def test_need_with_no_possible_pair_gets_nothing():
    table = [[50, 40],
             [None, None]]      # second need has no possible surplus
    for pairs in (greedy_assign(table), hungarian_assign(table), random_assign(table, 1)):
        assert [p[0] for p in pairs] == [0]   # only the first need is matched


def test_hungarian_never_returns_impossible_pairs():
    table = [[None, 70],
             [60, None]]
    assert sorted(hungarian_assign(table)) == [(0, 1, 70), (1, 0, 60)]


def test_all_impossible_gives_empty_list():
    table = [[None, None], [None, None]]
    assert greedy_assign(table) == []
    assert hungarian_assign(table) == []
    assert random_assign(table, 3) == []


def test_empty_input_gives_empty_list():
    assert hungarian_assign([]) == []
    assert greedy_assign([]) == []
    assert random_assign([], 1) == []


def test_every_method_uses_each_item_at_most_once():
    for pairs in (greedy_assign(THREE_BY_FOUR), hungarian_assign(THREE_BY_FOUR),
                  random_assign(THREE_BY_FOUR, 5)):
        assert uses_each_side_once(pairs)


# ---- full pipeline with real scoring ----------------------------------------------------------
def make_items():
    needs = [
        NeedItem("n1", 12.97, 77.59, Need("food", "rice_grains", 20, "urgent"), "homeA"),
        NeedItem("n2", 12.95, 77.57, Need("clothes", "blanket", 5, "medium"), "homeB"),
    ]
    surpluses = [
        SurplusItem("s1", 12.98, 77.60, Surplus("food", "rice_grains", 15, NOW + timedelta(hours=48)), "homeC"),
        SurplusItem("s2", 12.94, 77.56, Surplus("clothes", "blanket", 6, None), "homeD"),
    ]
    return needs, surpluses


def test_pipeline_pairs_matching_categories():
    needs, surpluses = make_items()
    for pairs in (greedy_match(needs, surpluses, NOW), hungarian_match(needs, surpluses, NOW),
                  random_match(needs, surpluses, NOW, seed=1)):
        assert sorted((p[0], p[1]) for p in pairs) == [("n1", "s1"), ("n2", "s2")]


def test_pipeline_skips_wrong_category():
    needs, surpluses = make_items()
    only_clothes_surplus = [surpluses[1]]
    pairs = greedy_match([needs[0]], only_clothes_surplus, NOW)   # food need, clothes surplus
    assert pairs == []


def test_pipeline_home_never_matches_itself():
    needs, surpluses = make_items()
    surpluses[0].institution_id = "homeA"       # same home as need n1
    matrix = build_matrix(needs, surpluses, NOW)
    assert matrix[0][0] is None
