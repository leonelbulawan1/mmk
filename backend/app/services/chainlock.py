"""Serialize appends to an owner's hash chains (entries, policy versions, audit log).

Each append reads the chain's last hash and links the new record to it. Two requests doing that at the same
time would read the same last hash, and the chain would fork (verify then reports "prev_hash does not match
previous record"). Locking the owner's row first makes the second request wait until the first commits.
On PostgreSQL this is SELECT ... FOR UPDATE, held until the transaction ends; SQLite already allows only one
writer at a time, and SQLAlchemy leaves FOR UPDATE out there.
"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import User


def lock_chain(db: Session, owner_id: int | None) -> None:
    if owner_id is None:
        return
    db.execute(select(User.id).where(User.id == owner_id).with_for_update())
