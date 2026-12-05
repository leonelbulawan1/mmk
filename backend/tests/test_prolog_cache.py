"""The Prolog answer cache reuses answers only for exactly the same question."""
import pytest

from app.prolog import engine
from app.prolog.engine import swipl_available

pytestmark = pytest.mark.skipif(not swipl_available(), reason="SWI-Prolog is required")

FACTS = ["entry(1, date(2020,1,1), text).", "beneficiary(maria)."]


def test_same_question_is_answered_from_the_cache(monkeypatch):
    engine.clear_cache()
    calls = []
    real = engine._run_uncached
    monkeypatch.setattr(engine, "_run_uncached", lambda f, g: calls.append(g) or real(f, g))
    first = engine._run(FACTS, "true")
    again = engine._run(FACTS, "true")
    assert first == again and len(calls) == 1


def test_any_change_is_a_new_question(monkeypatch):
    engine.clear_cache()
    calls = []
    monkeypatch.setattr(engine, "_run_uncached", lambda f, g: calls.append((tuple(f), g)) or "")
    engine._run(FACTS, "true")
    engine._run(FACTS + ["beneficiary(jose)."], "true")   # a new beneficiary / entry / policy
    engine._run(FACTS, "write(x)")                         # another goal (e.g. another day)
    assert len(calls) == 3


def test_failures_are_not_cached(monkeypatch):
    engine.clear_cache()
    def boom(f, g):
        raise engine.PrologError("timed out")
    monkeypatch.setattr(engine, "_run_uncached", boom)
    with pytest.raises(engine.PrologError):
        engine._run(FACTS, "true")
    assert not engine._CACHE
