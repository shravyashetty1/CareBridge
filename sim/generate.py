"""Fake but realistic data for the simulation. The same seed always gives the same data.

generate(seed) returns a Scenario: some care homes, and needs and surpluses posted over 4 weeks.
Every number you may want to change lives in GenParams (and the city in CITY_LAT / CITY_LNG).
"""
import random
from dataclasses import dataclass
from datetime import datetime, timedelta
from math import cos, pi, radians, sin, sqrt
from typing import List

from matching import NeedItem, SurplusItem
from scoring import Need, Surplus

CITY_LAT, CITY_LNG = 12.9716, 77.5946   # TODO: replace with your own city's centre

# (category, subcategory, perishable?, which homes use it). Slugs match the database.
# Food has four subcategories, so food posts are common (4 of the 10 entries).
CATALOG = [
    ("food", "rice_grains", True, "both"),
    ("food", "cooked_food", True, "both"),
    ("food", "fruit_veg", True, "both"),
    ("food", "dairy", True, "both"),
    ("clothes", "clothes", False, "both"),
    ("toys_books", "toys_books", False, "orphanage"),
    ("school_supplies", "school_supplies", False, "orphanage"),
    ("medical_supplies", "medical_supplies", True, "both"),
    ("hygiene", "hygiene", False, "both"),
    ("mobility_aids", "mobility_aids", False, "old_age_home"),
]


@dataclass(frozen=True)
class GenParams:
    """All assumed numbers for the data. Write each one in ASSUMPTIONS.md."""
    n_institutions: int = 12
    radius_km: float = 15.0
    weeks: int = 4
    posts_per_home_per_week: float = 3.0
    need_share: float = 0.5            # share of posts that are needs (the rest are surplus)
    orphanage_share: float = 0.5
    urgency_weights: tuple = (0.4, 0.4, 0.2)   # low, medium, urgent
    min_qty: int = 5
    max_qty: int = 50
    min_shelf_days: int = 1            # perishable surplus expires 1 to 14 days after posting
    max_shelf_days: int = 14
    start: datetime = datetime(2026, 12, 1, 0, 0, 0)
    city_lat: float = CITY_LAT
    city_lng: float = CITY_LNG


@dataclass
class Institution:
    id: str
    type: str          # "orphanage" or "old_age_home"
    lat: float
    lng: float


@dataclass
class NeedPost:
    item: NeedItem
    posted_at: datetime


@dataclass
class SurplusPost:
    item: SurplusItem
    posted_at: datetime


@dataclass
class Scenario:
    start: datetime
    institutions: List[Institution]
    needs: List[NeedPost]
    surpluses: List[SurplusPost]


def random_point(rng: random.Random, lat: float, lng: float, radius_km: float):
    """A random point inside a circle of radius_km around (lat, lng)."""
    dist = radius_km * sqrt(rng.random())          # sqrt keeps points evenly spread
    angle = 2 * pi * rng.random()
    dlat = dist * cos(angle) / 111.0               # about 111 km per degree of latitude
    dlng = dist * sin(angle) / (111.0 * cos(radians(lat)))
    return lat + dlat, lng + dlng


def generate(seed: int, params: GenParams = GenParams()) -> Scenario:
    rng = random.Random(seed)

    homes = []
    for i in range(params.n_institutions):
        lat, lng = random_point(rng, params.city_lat, params.city_lng, params.radius_km)
        kind = "orphanage" if rng.random() < params.orphanage_share else "old_age_home"
        homes.append(Institution(f"home-{i + 1:02d}", kind, lat, lng))

    n_posts = round(params.n_institutions * params.posts_per_home_per_week * params.weeks)
    span_seconds = params.weeks * 7 * 24 * 3600
    times = sorted(params.start + timedelta(seconds=rng.randrange(span_seconds)) for _ in range(n_posts))

    needs, surpluses = [], []
    for posted_at in times:
        home = rng.choice(homes)
        allowed = [c for c in CATALOG if c[3] in ("both", home.type)]
        category, sub, perishable, _ = rng.choice(allowed)
        qty = rng.randint(params.min_qty, params.max_qty)
        if rng.random() < params.need_share:
            urgency = rng.choices(["low", "medium", "urgent"], weights=params.urgency_weights)[0]
            item = NeedItem(f"need-{len(needs) + 1:03d}", home.lat, home.lng,
                            Need(category, sub, qty, urgency), home.id)
            needs.append(NeedPost(item, posted_at))
        else:
            expires = None
            if perishable:
                hours = rng.randint(params.min_shelf_days * 24, params.max_shelf_days * 24)
                expires = posted_at + timedelta(hours=hours)
            item = SurplusItem(f"surplus-{len(surpluses) + 1:03d}", home.lat, home.lng,
                               Surplus(category, sub, qty, expires), home.id)
            surpluses.append(SurplusPost(item, posted_at))

    return Scenario(params.start, homes, needs, surpluses)





