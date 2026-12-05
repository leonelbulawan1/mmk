"""Error reports never carry diary text, tokens or personal details."""
from app import monitoring


def test_scrub_removes_bodies_tokens_user_and_variables():
    event = {
        "request": {"data": '{"text": "my private entry"}', "cookies": {"s": "1"}, "query_string": "q=secret",
                    "headers": {"Authorization": "Bearer abc", "User-Agent": "x"}},
        "user": {"email": "elena@example.com"},
        "exception": {"values": [{"stacktrace": {"frames": [{"function": "f", "vars": {"text": "my private entry"}}]}}]},
    }
    out = monitoring._scrub(event, None)
    flat = repr(out)
    assert "my private entry" not in flat and "Bearer" not in flat and "elena" not in flat and "secret" not in flat
    assert out["request"]["headers"] == {"User-Agent": "x"}


def test_without_dsn_nothing_is_set_up(monkeypatch):
    monkeypatch.delenv("SENTRY_DSN", raising=False)
    monitoring.init()
    assert monitoring._enabled is False
