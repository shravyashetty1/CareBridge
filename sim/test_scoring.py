"""pytest tests for scoring.py (v2). Run from the sim folder with:  pytest -v"""
import json
from datetime import datetime, timedelta, timezone

import pytest

from scoring import (WORDS_FILE, Need, ScoringParams, Surplus, category_fit,
                     item_key, same_item, score)

NOW = datetime(2026, 11, 6, 12, 0, 0, tzinfo=timezone.utc)  # fixed time so tests never change


# ---- small helpers so each test is short ---------------------------------
def make_need(category="food", sub="rice", qty=10, urgency="medium", item=None, unit="kg"):
    return Need(category, sub, qty, urgency, sub if item is None else item, unit)


def make_surplus(category="food", sub="rice", qty=10, hours=None, item=None, unit="kg"):
    expires = None if hours is None else NOW + timedelta(hours=hours)
    return Surplus(category, sub, qty, expires, sub if item is None else item, unit)


# ---- hand-calculated checks (anchor the formula to real arithmetic) -------
def test_perishable_hand_calculated():
    # C=1, D=1-10/25=0.6, U=1.0, E=1-24/168  ->  100*(0.4+0.12+0.2+0.2*E)
    result = score(make_need(urgency="urgent"), make_surplus(hours=24), 10, NOW)
    expected = 100 * (0.4 * 1 + 0.2 * 0.6 + 0.2 * 1.0 + 0.2 * (1 - 24 / 168))
    assert result == pytest.approx(expected)
    assert result == pytest.approx(89.142857, abs=1e-4)


def test_non_perishable_same_parent_hand_calculated():
    # Same parent only (C=0.25), 5 km (D=0.8), urgent (U=1). Weights 0.5/0.25/0.25
    n = make_need("clothes", "blanket", urgency="urgent")
    s = make_surplus("clothes", "jacket")
    assert score(n, s, 5, NOW) == pytest.approx(57.5)


def test_substitute_hand_calculated():
    # Same subcategory, different item (C=0.5), 5 km (D=0.8), medium (U=0.6)
    n = make_need("food", "rice_grains", item="wheat flour")
    s = make_surplus("food", "rice_grains", item="rice")
    assert score(n, s, 5, NOW) == pytest.approx(60.0)


# ---- ranking rules from the runbook ---------------------------------------
def test_food_expiring_tomorrow_beats_expiring_in_30_days():
    soon = score(make_need(), make_surplus(hours=24), 5, NOW)
    late = score(make_need(), make_surplus(hours=24 * 30), 5, NOW)
    assert soon > late


def test_closer_pair_beats_farther_pair():
    near = score(make_need(), make_surplus(hours=48), 2, NOW)
    far = score(make_need(), make_surplus(hours=48), 20, NOW)
    assert near > far


def test_urgent_need_beats_low_need():
    urgent = score(make_need(urgency="urgent"), make_surplus(hours=48), 5, NOW)
    low = score(make_need(urgency="low"), make_surplus(hours=48), 5, NOW)
    assert urgent > low


def test_same_item_beats_substitute_beats_same_parent():
    n = make_need("food", "rice_grains", item="wheat flour")
    same = score(n, make_surplus("food", "rice_grains", item="atta"), 5, NOW)
    substitute = score(n, make_surplus("food", "rice_grains", item="rice"), 5, NOW)
    parent = score(n, make_surplus("food", "fruit_veg", item="apples"), 5, NOW)
    assert same > substitute > parent


# ---- filters (must return None) -------------------------------------------
def test_wrong_category_returns_none():
    assert score(make_need("food"), make_surplus("clothes", "jacket"), 5, NOW) is None


def test_already_expired_returns_none():
    assert score(make_need(), make_surplus(hours=-3), 5, NOW) is None


def test_expires_before_delivery_possible_returns_none():
    # 2 hours left but delivery needs at least 4 hours
    assert score(make_need(), make_surplus(hours=2), 5, NOW) is None


def test_exactly_min_delivery_hours_is_still_allowed():
    assert score(make_need(), make_surplus(hours=4), 5, NOW) is not None


def test_zero_surplus_quantity_returns_none():
    assert score(make_need(), make_surplus(qty=0, hours=48), 5, NOW) is None


def test_zero_need_quantity_returns_none():
    assert score(make_need(qty=0), make_surplus(hours=48), 5, NOW) is None


def test_different_units_return_none():
    n = make_need("food", "rice_grains", item="wheat flour", unit="kg")
    s = make_surplus("food", "rice_grains", item="packed biscuits", unit="packets")
    assert score(n, s, 5, NOW) is None


# ---- item names: cleaning, synonyms, same item ------------------------------
def test_item_key_removes_brand_digits_and_units():
    assert item_key("Aashirvaad atta 5kg") == ("wheat", "flour")


def test_synonym_makes_the_same_item():
    assert same_item("wheat flour", "Aashirvaad atta 5kg")


def test_different_items_are_not_the_same():
    assert not same_item("wheat flour", "rice")


def test_shared_main_word_is_the_same_item():
    assert same_item("soap bars", "bath soap")


def test_stop_words_only_differ_is_the_same_item():
    assert same_item("rice 5 kg bag", "rice")


def test_describing_words_do_not_make_items_equal():
    assert same_item("packed biscuits", "biscuits")
    assert not same_item("packed biscuits", "packed rice")


def test_blank_names_count_as_the_same_item():
    # keeps the old behaviour for simulation data that has no item names
    assert same_item("", "")


def test_category_fit_three_levels():
    p = ScoringParams()
    n = make_need("food", "rice_grains", item="wheat flour")
    assert category_fit(n, make_surplus("food", "rice_grains", item="atta"), p) == 1.0
    assert category_fit(n, make_surplus("food", "rice_grains", item="rice"), p) == 0.5
    assert category_fit(n, make_surplus("food", "fruit_veg", item="apples"), p) == 0.25
    assert category_fit(n, make_surplus("clothes", "jacket"), p) is None


def test_old_style_objects_without_item_and_unit_still_work():
    # the simulation builds Need(category, sub, qty, urgency) with no item or unit
    n = Need("food", "rice", 10, "medium")
    s = Surplus("food", "rice", 10)
    assert score(n, s, 0, NOW) is not None


def test_word_file_has_the_two_lists():
    with open(WORDS_FILE, encoding="utf-8") as f:
        words = json.load(f)
    assert isinstance(words["stop_words"], list) and len(words["stop_words"]) > 10
    assert isinstance(words["synonyms"], dict) and len(words["synonyms"]) > 10


# ---- non-perishable and edge cases ------------------------------------------
def test_non_perishable_is_not_penalised():
    n = make_need("mobility_aids", "wheelchair", urgency="urgent")
    s = make_surplus("mobility_aids", "wheelchair")  # no expiry date
    # same item, 0 km, urgent -> every factor is 1.0 -> 100
    assert score(n, s, 0, NOW) == pytest.approx(100.0)


def test_distance_beyond_d_max_gives_zero_distance_credit():
    far = score(make_need(), make_surplus(hours=48), 25, NOW)
    farther = score(make_need(), make_surplus(hours=48), 500, NOW)
    assert far == pytest.approx(farther)  # both have D = 0


def test_score_is_always_between_0_and_100():
    for km in (0, 10, 25, 100):
        for urg in ("low", "medium", "urgent"):
            for hrs in (5, 48, 400, None):
                s = score(make_need(urgency=urg), make_surplus(hours=hrs), km, NOW)
                assert 0 <= s <= 100


def test_unknown_urgency_raises_error():
    with pytest.raises(ValueError):
        score(make_need(urgency="super-duper"), make_surplus(hours=48), 5, NOW)


def test_changing_weights_changes_score():
    heavy_distance = ScoringParams(w_c=0.1, w_d=0.7, w_u=0.1, w_e=0.1)
    default = score(make_need(), make_surplus(hours=48), 2, NOW)
    tuned = score(make_need(), make_surplus(hours=48), 2, NOW, heavy_distance)
    assert default != tuned
