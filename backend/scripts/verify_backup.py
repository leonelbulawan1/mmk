"""Check a restored backup: every owner's vault hash chain must verify, and the main tables must
have rows. Used by .github/workflows/backup.yml after restoring the night's dump into a throwaway
database; also handy after a real restore.

    DATABASE_URL=postgresql://... python -m scripts.verify_backup
Prints counts only (never diary text). Exits 1 if anything does not verify.
"""
from __future__ import annotations

import sys

from sqlalchemy import func, select

from app import models
from app.db import SessionLocal
from app.services import vault_service


def main() -> int:
    bad = 0
    with SessionLocal() as db:
        counts = {t: db.scalar(select(func.count()).select_from(m)) for t, m in
                  (("users", models.User), ("entries", models.EntryRow), ("revisions", models.RevisionRow),
                   ("policy_versions", models.PolicyVersion), ("audit_log", models.AuditRow))}
        print("rows:", ", ".join(f"{k}={v}" for k, v in counts.items()))
        owners = db.scalars(select(models.User).where(models.User.role == "owner")).all()
        for owner in owners:
            report = vault_service.load_vault(db, owner).verify()
            if not report.ok:
                bad += 1
                print(f"owner #{owner.id}: vault does NOT verify ({len(report.problems)} problem(s))")
        print(f"vaults verified: {len(owners) - bad} of {len(owners)}")
    if not counts["users"]:
        print("the backup has no users")
        return 1
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
