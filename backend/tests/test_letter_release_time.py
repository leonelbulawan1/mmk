"""Write letter: set recipient AND time (the prototype's owner flow). A letter dated today with a time
opens only from that time; letters without a time are unchanged."""
from datetime import datetime, time, timedelta

import pytest

from app.config import today
from app.domain.entries import LetterEntry
from app.prolog import engine as prolog_engine
from app.routers import entries as entries_router
from app.services import notify

from .conftest import login, make_beneficiary, make_owner
from .test_death_notices import FakeSMTP, smtp  # noqa: F401  (fixture)

pytestmark = pytest.mark.skipif(not prolog_engine.swipl_available(), reason="SWI-Prolog is required")


def _clock(monkeypatch, hh, mm):
    from zoneinfo import ZoneInfo

    from app.config import settings
    fixed = datetime.combine(today(), time(hh, mm), ZoneInfo(settings.timezone))
    monkeypatch.setattr(prolog_engine, "local_now", lambda: fixed)
    monkeypatch.setattr(entries_router, "local_now", lambda: fixed)


def _send(client, h, **extra):
    body = {"title": "Morning", "text": "good morning roby", "entry_date": today().isoformat(), "kind": "letter",
            "recipient": "roby", "release_on": today().isoformat(), "release_on_death": False,
            "deliver_while_alive": True, **extra}
    return client.post("/api/entries", headers=h, json=body)


@pytest.fixture()
def people(db):
    owner = make_owner(db, "time.letters@example.com", "Kean Gito")
    roby = make_beneficiary(db, owner, "roby", "Roby Flores")
    return owner, roby


def test_a_letter_waits_for_its_time_then_opens(client, db, smtp, people, monkeypatch):
    owner, roby = people
    _clock(monkeypatch, 7, 59)
    r = _send(client, login(client, owner.email), release_time="08:00")
    assert r.status_code == 201, r.text
    assert r.json()["entry"]["release_time"] == "08:00"
    assert r.json()["delivery"]["status"] == "scheduled" and r.json()["delivery"]["opens_time"] == "08:00"
    hr = login(client, roby.email)
    assert client.get("/api/letters", headers=hr).json() == []
    assert notify.sweep_letters_due_today(db) == 0

    _clock(monkeypatch, 8, 0)
    assert notify.sweep_letters_due_today(db) == 1  # the minute sweep emails it at 8:00
    assert FakeSMTP.sent[-1]["To"] == roby.email
    assert [x["text"] for x in client.get("/api/letters", headers=hr).json()] == ["good morning roby"]
    assert notify.sweep_letters_due_today(db) == 0  # once only


def test_a_letter_without_a_time_opens_at_the_start_of_its_day(client, db, smtp, people, monkeypatch):
    owner, roby = people
    _clock(monkeypatch, 0, 1)
    r = _send(client, login(client, owner.email))
    assert r.json()["delivery"]["status"] == "delivered"


@pytest.mark.parametrize("extra,status", [
    ({"release_time": "8:00"}, 422), ({"release_time": "24:00"}, 422), ({"release_time": "08:60"}, 422),
    ({"release_time": "08:00", "release_on": None, "release_on_death": True, "deliver_while_alive": False}, 422),
])
def test_the_time_is_checked(client, people, extra, status):
    owner, _ = people
    assert _send(client, login(client, owner.email), **extra).status_code == status


def test_the_time_is_hashed_only_when_set():
    from datetime import timezone

    from app.processing.pure import Extraction

    base = dict(entry_id=1, owner_id=1, seq=1, title="t", original_text="x", entry_date=today(),
                created_at=datetime(2026, 12, 1, tzinfo=timezone.utc), writing_mode="verbatim",
                extraction=Extraction(topics=frozenset(), names=frozenset()), summary="",
                recipient_handle="roby", release_on=today() + timedelta(days=1), release_on_death=False)
    plain = LetterEntry(**base)
    timed = LetterEntry(**base, release_time="08:00")
    assert "release_time" not in plain.hash_payload()  # letters written before keep their hashes
    assert timed.hash_payload()["release_time"] == "08:00"
    with pytest.raises(ValueError):
        LetterEntry(**{**base, "release_on": None, "release_on_death": True}, release_time="08:00")


def test_a_letter_not_yet_open_says_when(client, db, smtp, people, monkeypatch):
    """Release Date Not Reached: the recipient sees the title and when it opens, never the text."""
    owner, roby = people
    ana = make_beneficiary(db, owner, "ana", "Ana Cruz")
    _clock(monkeypatch, 7, 0)
    ho = login(client, owner.email)
    lid = _send(client, ho, release_time="08:00").json()["entry"]["id"]
    other = _send(client, ho, recipient="ana", title="For Ana", text="hello ana").json()["entry"]["id"]
    diary = client.post("/api/entries", headers=ho, json={"title": "d", "text": "a diary day", "kind": "text",
                                                          "entry_date": today().isoformat()}).json()["entry"]["id"]
    hr = login(client, roby.email)
    up = client.get("/api/letters/upcoming", headers=hr).json()
    assert up == [{"entry_id": lid, "title": "Morning", "opens_on": today().isoformat(), "opens_time": "08:00"}]
    r = client.get(f"/api/letters/{lid}", headers=hr)
    assert r.status_code == 423 and r.json()["detail"]["opens_time"] == "08:00"
    assert "good morning" not in r.text
    for eid in (other, diary, 99999):  # someone else's letter, a diary entry, nothing: all simply not found
        assert client.get(f"/api/letters/{eid}", headers=hr).status_code == 404
    _clock(monkeypatch, 8, 5)
    assert client.get(f"/api/letters/{lid}", headers=hr).json()["text"] == "good morning roby"
    assert client.get("/api/letters/upcoming", headers=hr).json() == []
    assert client.get(f"/api/letters/{lid}", headers=ho).status_code == 403  # owners use their own pages
