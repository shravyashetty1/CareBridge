




"""Three ways to pair needs with surplus: random, greedy and Hungarian (optimal).

Plan: 1) build a table of scores (rows = needs, columns = surpluses),
      2) let each method pick pairs from that table,
      3) turn the picked positions back into ids.
A cell is None when the pair is impossible (score() returned None).
"""
import random
from dataclasses import dataclass
from datetime import datetime
from math import asin, cos, radians, sin, sqrt
from typing import List, Optional, Tuple

from scipy.optimize import linear_sum_assignment

from scoring import Need, ScoringParams, Surplus, score

# Stand-in score for impossible pairs inside the Hungarian method (see hungarian_assign)
IMPOSSIBLE = -1_000_000.0


# ---- 1. Wrappers: scoring.py has no id or location, so we add them here ----
@dataclass
class NeedItem:
    id: str
    lat: float
    lng: float
    need: Need
    institution_id: str = ""   # optional: a home never matches with itself


@dataclass
class SurplusItem:
    id: str
    lat: float
    lng: float
    surplus: Surplus
    institution_id: str = ""


def haversine_km(lat1, lng1, lat2, lng2) -> float:
    """Straight-line distance in km between two lat/lng points."""
    dlat, dlng = radians(lat2 - lat1), radians(lng2 - lng1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlng / 2) ** 2
    return 2 * 6371 * asin(sqrt(a))


# ---- 2. The score table ------------------------------------------------------
def pair_score(n: NeedItem, s: SurplusItem, now: datetime,
               params: ScoringParams = ScoringParams()) -> Optional[float]:
    """Score for one pair, or None if the pair is impossible."""
    if n.institution_id and n.institution_id == s.institution_id:
        return None
    km = haversine_km(n.lat, n.lng, s.lat, s.lng)
    return score(n.need, s.surplus, km, now, params)


def build_matrix(needs, surpluses, now, params: ScoringParams = ScoringParams()):
    """matrix[i][j] = score of need i with surplus j (None = impossible)."""
    return [[pair_score(n, s, now, params) for s in surpluses] for n in needs]


# ---- 3. The three methods, working on the table ----------------------------------
# Each returns a list of (row, column, score) with every row and column used at most once.
def _take_in_order(cells):
    """Walk through (score, row, col) cells in order, keeping a pair if both sides are free."""
    used_rows, used_cols, picked = set(), set(), []
    for value, i, j in cells:
        if i not in used_rows and j not in used_cols:
            picked.append((i, j, value))
            used_rows.add(i)
            used_cols.add(j)
    return picked


def _possible_cells(matrix):
    return [(v, i, j) for i, row in enumerate(matrix) for j, v in enumerate(row) if v is not None]


def random_assign(matrix, seed: int = 0):
    """Shuffle all possible pairs (same seed, same shuffle), then take them in that order."""
    cells = _possible_cells(matrix)
    random.Random(seed).shuffle(cells)
    return _take_in_order(cells)


def greedy_assign(matrix):
    """Best pair first, then the best remaining pair, and so on."""
    cells = sorted(_possible_cells(matrix), key=lambda c: (-c[0], c[1], c[2]))
    return _take_in_order(cells)


def hungarian_assign(matrix):
    """Best overall arrangement (scipy's Hungarian solver).

    The solver must fill every row, so impossible pairs get a huge negative score:
    it avoids them whenever it can. Any impossible pair it is still forced to take is dropped.
    Note: this makes it fill as many possible pairs as it can first, then maximise the total.
    """
    if not matrix or not matrix[0]:
        return []
    filled = [[IMPOSSIBLE if v is None else v for v in row] for row in matrix]
    rows, cols = linear_sum_assignment(filled, maximize=True)
    return [(int(i), int(j), matrix[int(i)][int(j)])
            for i, j in zip(rows, cols) if matrix[int(i)][int(j)] is not None]


# ---- 4. Public functions: lists of items in, (need_id, surplus_id, score) out ---------
def _to_ids(pairs, needs, surpluses) -> List[Tuple[str, str, float]]:
    return [(needs[i].id, surpluses[j].id, v) for i, j, v in pairs]


def random_match(needs, surpluses, now, seed: int = 0, params: ScoringParams = ScoringParams()):
    return _to_ids(random_assign(build_matrix(needs, surpluses, now, params), seed), needs, surpluses)


def greedy_match(needs, surpluses, now, params: ScoringParams = ScoringParams()):
    return _to_ids(greedy_assign(build_matrix(needs, surpluses, now, params)), needs, surpluses)


def hungarian_match(needs, surpluses, now, params: ScoringParams = ScoringParams()):
    return _to_ids(hungarian_assign(build_matrix(needs, surpluses, now, params)), needs, surpluses)


def total_score(pairs) -> float:
    """Sum of the scores in a list of pairs."""
    return sum(p[-1] for p in pairs)
