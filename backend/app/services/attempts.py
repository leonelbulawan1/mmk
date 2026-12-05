"""Limits on wrong sign-in and activation attempts, so a password or invite code cannot be guessed.

Wrong attempts are stored in the ``login_attempts`` table for a sliding window, so the limit holds
across restarts and when the free server sleeps. Rows older than the window are removed as we go.
"""
from __future__ import annotations

import time

from fastapi import HTTPException, Request
from sqlalchemy import delete, func, select

from ..db import SessionLocal
from ..models import LoginAttempt

WINDOW_SECONDS = 15 * 60
PER_ACCOUNT = 5    # wrong attempts for one email within the window
PER_ADDRESS = 20   # wrong attempts from one network address within the window


def client_ip(request: Request | None) -> str:
    if request is None:
        return "unknown"
    fwd = request.headers.get("x-forwarded-for", "")  # set by Render's proxy
    return (fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else "")) or "unknown"


def _keys(kind: str, email: str, ip: str) -> tuple[str, str]:
    return f"{kind}:e:{(email or '').strip().lower()}"[:320], f"{kind}:ip:{ip}"[:320]


def check(kind: str, email: str, ip: str) -> None:
    """Raise 429 if this email or address has failed too often recently."""
    now = time.time()
    acct, addr = _keys(kind, email, ip)
    with SessionLocal() as db:
        db.execute(delete(LoginAttempt).where(LoginAttempt.at < now - WINDOW_SECONDS))
        db.commit()
        rows = db.execute(select(LoginAttempt.key, func.count(), func.min(LoginAttempt.at))
                          .where(LoginAttempt.key.in_((acct, addr))).group_by(LoginAttempt.key)).all()
    counts = {k: (n, first) for k, n, first in rows}
    blocked = [first for k, (n, first) in counts.items() if n >= (PER_ACCOUNT if k == acct else PER_ADDRESS)]
    if blocked:
        minutes = max(1, int((WINDOW_SECONDS - (now - min(blocked))) // 60) + 1)
        raise HTTPException(429, f"Too many attempts. Try again in {minutes} minute{'s' if minutes != 1 else ''}, "
                                 "or reset your password.")


def failed(kind: str, email: str, ip: str) -> None:
    now = time.time()
    with SessionLocal() as db:
        db.add_all([LoginAttempt(key=k, at=now) for k in _keys(kind, email, ip)])
        db.commit()


def succeeded(kind: str, email: str) -> None:
    acct, _ = _keys(kind, email, "")
    with SessionLocal() as db:
        db.execute(delete(LoginAttempt).where(LoginAttempt.key == acct))
        db.commit()


def reset_all() -> None:  # tests (the table may not exist yet before a test builds the database)
    from sqlalchemy.exc import DBAPIError

    with SessionLocal() as db:
        try:
            db.execute(delete(LoginAttempt))
            db.commit()
        except DBAPIError:
            db.rollback()
