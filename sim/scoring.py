"""CareBridge scoring function v2 (item-aware).

A (need, surplus) pair is first FILTERED by hard rules, then SCORED 0-100.
Every number you might want to tune lives in ScoringParams, not in the code.
The word lists that decide whether two item names are "the same item" live in
item_words.json, which the matching engine copies, so both always agree.

What v2 adds to v1:
  * Need and Surplus carry the typed item name and the unit.
  * Different units -> filtered out (kg is never matched with packets).
  * Category fit has three levels: same item 1.0, substitute 0.5, same parent only 0.25.
"""
import json
import re
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Optional

# Allowed urgency words and their values (factor U)
URGENCY_VALUES = {"low": 0.3, "medium": 0.6, "urgent": 1.0}

# ---- word lists (shared with the engine) -----------------------------------
WORDS_FILE = Path(__file__).with_name("item_words.json")
with WORDS_FILE.open(encoding="utf-8") as _f:
    _WORDS = json.load(_f)
STOP_WORDS = frozenset(_WORDS["stop_words"])   # units, brands, describing words
SYNONYMS = dict(_WORDS["synonyms"])            # word -> its standard word(s)

_LETTER_RUNS = re.compile(r"[a-z]+")  # digits and punctuation are not letters, so they vanish


@dataclass(frozen=True)
class ScoringParams:
    """All tunable settings. Change these in the simulation, not in score()."""
    w_c: float = 0.4               # weight: category fit
    w_d: float = 0.2               # weight: distance
    w_u: float = 0.2               # weight: urgency
    w_e: float = 0.2               # weight: expiry (perishables only)
    d_max_km: float = 25.0         # distance at which D becomes 0
    horizon_hours: float = 168.0   # H: 7 days, expiry horizon
    min_delivery_hours: float = 4.0  # approved by the team on 4 Dec
    same_parent_fit: float = 0.25  # C when only the parent category matches
    substitute_fit: float = 0.5    # C for the same subcategory but a different item


@dataclass
class Need:
    category: str       # parent category, e.g. "food"
    subcategory: str    # e.g. "rice_grains"
    quantity: float
    urgency: str        # "low" | "medium" | "urgent"
    item: str = ""      # the typed name, e.g. "Wheat flour" (empty = not known)
    unit: str = ""      # e.g. "kg"


@dataclass
class Surplus:
    category: str
    subcategory: str
    quantity: float
    expires_at: Optional[datetime] = None  # None means non-perishable
    item: str = ""
    unit: str = ""


def item_key(name: str) -> tuple:
    """Clean an item name into its words.

    lowercase -> keep letter runs only (drops digits and punctuation) ->
    drop stop words -> replace synonyms by their standard words.
    'Aashirvaad atta 5kg' -> ('wheat', 'flour')
    """
    words = [w for w in _LETTER_RUNS.findall(name.lower()) if w not in STOP_WORDS]
    cleaned = []
    for w in words:
        cleaned.extend(SYNONYMS.get(w, w).split())
    return tuple(cleaned)


def same_item(a: str, b: str) -> bool:
    """True if the cleaned names share at least one word.

    If a name cleans down to nothing (blank, or only stop words), fall back to
    comparing the raw names, so two blank names still count as the same item.
    """
    ka, kb = set(item_key(a)), set(item_key(b))
    if not ka or not kb:
        return a.strip().lower() == b.strip().lower()
    return bool(ka & kb)


def category_fit(need: Need, surplus: Surplus, params: ScoringParams) -> Optional[float]:
    """Factor C. Returns None if the categories are incompatible."""
    if need.category != surplus.category:
        return None
    if need.subcategory == surplus.subcategory:
        if same_item(need.item, surplus.item):
            return 1.0                    # same item
        return params.substitute_fit      # substitute: same subcategory, other item
    return params.same_parent_fit         # same parent only


def distance_factor(distance_km: float, params: ScoringParams) -> float:
    """Factor D: 1.0 at 0 km, falling to 0 at d_max_km (never below 0)."""
    return max(0.0, 1.0 - distance_km / params.d_max_km)


def urgency_factor(urgency: str) -> float:
    """Factor U. Raises an error on an unknown word so typos are caught."""
    try:
        return URGENCY_VALUES[urgency]
    except KeyError:
        raise ValueError(f"Unknown urgency: {urgency!r}")


def expiry_factor(hours_left: float, params: ScoringParams) -> float:
    """Factor E: 1.0 when about to expire, 0 when 'horizon' hours or more remain."""
    return 1.0 - min(hours_left / params.horizon_hours, 1.0)


def score(
    need: Need,
    surplus: Surplus,
    distance_km: float,
    now: datetime,
    params: ScoringParams = ScoringParams(),
) -> Optional[float]:
    """Return a score from 0 to 100, or None if the pair is filtered out."""
    # ---- Step 1: hard filters -------------------------------------------
    if need.quantity <= 0 or surplus.quantity <= 0:
        return None

    if need.unit != surplus.unit:
        return None  # v2: kg is never matched with packets

    c = category_fit(need, surplus, params)
    if c is None:
        return None

    hours_left = None
    if surplus.expires_at is not None:
        hours_left = (surplus.expires_at - now).total_seconds() / 3600
        if hours_left < params.min_delivery_hours:
            return None  # would expire before it could be delivered

    # ---- Step 2: the factors --------------------------------------------
    d = distance_factor(distance_km, params)
    u = urgency_factor(need.urgency)

    # ---- Step 3: combine with weights -----------------------------------
    if hours_left is None:
        # Non-perishable: drop E and rescale the other weights to sum to 1
        total_w = params.w_c + params.w_d + params.w_u
        raw = (params.w_c * c + params.w_d * d + params.w_u * u) / total_w
    else:
        e = expiry_factor(hours_left, params)
        raw = params.w_c * c + params.w_d * d + params.w_u * u + params.w_e * e

    return 100.0 * raw
