"""Concurrent appends must not fork a hash chain (see app/services/chainlock.py).

Runs only against PostgreSQL (set PG_TEST_URL, e.g. postgresql+psycopg://postgres@/race?host=/tmp&port=55432),
since SQLite allows a single writer and cannot show the race. Without the lock this produced dozens of
"prev_hash does not match previous record" breaks out of 80 records; with it, none.
"""
import os
import threading

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models import User
from app.services import audit

PG = os.environ.get("PG_TEST_URL")


@pytest.mark.skipif(not PG, reason="needs PostgreSQL (PG_TEST_URL)")
def test_parallel_audit_appends_keep_one_chain():
    eng = create_engine(PG, pool_size=10)
    Base.metadata.drop_all(eng)
    Base.metadata.create_all(eng)
    Session = sessionmaker(bind=eng)
    with Session() as s:
        u = User(role="owner", email="race@example.com", display_name="Race Test", password_hash="x")
        s.add(u)
        s.commit()
        oid = u.id
    start = threading.Barrier(8)

    def work(i):
        with Session() as s:
            owner = s.get(User, oid)
            start.wait()
            for k in range(10):
                audit.record(s, oid, owner, "race.test", {"t": i, "k": k})

    threads = [threading.Thread(target=work, args=(i,)) for i in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    with Session() as s:
        report = audit.verify(s, oid)
    assert report.ok and report.length == 80, report.problems[:3]
