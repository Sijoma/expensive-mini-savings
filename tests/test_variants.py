"""Load forecast variants of the backtest: parsing and the causal learner (no measurement data needed)."""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest

from backtest.variants import EMA_SHARE, Learner, Variant, parse


def test_parse():
    assert parse("none") == Variant("none")
    assert parse("rec0.95") == Variant("rec", 0.95)
    assert parse("ema0.15x0.95") == Variant("ema", 0.15, 0.95)
    assert parse("lvlmed24x0.9") == Variant("lvlmed", 24.0, 0.9)
    assert parse("away12x0.95") == Variant("away", 12.0, 0.95)


@pytest.mark.parametrize("name", ["ema", "oraclex2", "foo1", "rec"])
def test_parse_rejects(name):
    with pytest.raises(ValueError):
        parse(name)


def feed_hours(learner: Learner, start: datetime, hours: int, load_kw: float) -> None:
    for q in range(hours * 4 + 1):  # one more quarter hour closes the last hour
        learner.feed(start + timedelta(minutes=15 * q), load_kw)


def test_learner_blends_each_hour_once():
    learner = Learner()
    before = learner.ema[3]
    feed_hours(learner, datetime(2026, 12, 1, 3), 1, 2.0)
    assert learner.ema[3] == pytest.approx(before * (1 - EMA_SHARE) + 2.0 * EMA_SHARE)
    assert learner.history[3] == [2.0]


def test_level_follows_recent_consumption():
    learner = Learner()
    assert learner.level(6) == 1.0  # not enough hours yet
    feed_hours(learner, datetime(2026, 12, 1, 0), 6, 0.0)
    assert learner.level(6) == 0.3  # empty house: clipped at the lower bound


def test_median_of_recent_days():
    learner = Learner()
    for day, load in enumerate([1.0, 5.0, 2.0]):
        feed_hours(learner, datetime(2026, 12, 1 + day, 10), 1, load)
    assert learner.median(10, 3) == 2.0
    assert learner.median(10, 1) == 2.0
    assert learner.median(15, 7) == learner.ema[15]  # no history: the profile
