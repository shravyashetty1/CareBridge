"""pytest tests for generate.py. Run from the sim folder with:  pytest -v"""
from datetime import timedelta

from generate import CATALOG, GenParams, generate
from matching import haversine_km

PERISHABLE_SUBS = {sub for _, sub, perishable, _ in CATALOG if perishable}


def test_same_seed_gives_same_data():
    assert generate(7) == generate(7)


def test_different_seed_gives_different_data():
    assert generate(1) != generate(2)


def test_number_of_posts():
    p = GenParams()
    s = generate(1)
    assert len(s.institutions) == p.n_institutions
    assert len(s.needs) + len(s.surpluses) == round(p.n_institutions * p.posts_per_home_per_week * p.weeks)


def test_homes_are_inside_the_area():
    p = GenParams()
    for home in generate(3).institutions:
        assert haversine_km(p.city_lat, p.city_lng, home.lat, home.lng) <= p.radius_km + 0.5


def test_posts_are_inside_the_four_weeks():
    p = GenParams()
    s = generate(4)
    for post in s.needs + s.surpluses:
        assert p.start <= post.posted_at < p.start + timedelta(weeks=p.weeks)


def test_perishable_surplus_expires_1_to_14_days_after_posting():
    surplus = generate(5).surpluses
    seen = 0
    for post in surplus:
        exp = post.item.surplus.expires_at
        if post.item.surplus.subcategory in PERISHABLE_SUBS:
            assert exp is not None
            assert timedelta(days=1) <= exp - post.posted_at <= timedelta(days=14)
            seen += 1
        else:
            assert exp is None
    assert seen > 0


def test_toys_only_at_orphanages_and_mobility_aids_only_at_old_age_homes():
    s = generate(6)
    kind = {h.id: h.type for h in s.institutions}
    for post in s.needs + s.surpluses:
        item = post.item
        cat = (item.need if hasattr(item, "need") else item.surplus).category
        if cat in ("toys_books", "school_supplies"):
            assert kind[item.institution_id] == "orphanage"
        if cat == "mobility_aids":
            assert kind[item.institution_id] == "old_age_home"


def test_quantities_and_urgency_are_valid():
    for post in generate(8).needs:
        assert 5 <= post.item.need.quantity <= 50
        assert post.item.need.urgency in ("low", "medium", "urgent")
    