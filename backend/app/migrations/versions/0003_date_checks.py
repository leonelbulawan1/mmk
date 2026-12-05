"""Dates and times must look like ISO 8601 (PostgreSQL).

Dates stay text on purpose: entries' and revisions' created_at strings are part of the vault's hash
chain (domain/entries.py), so turning them into TIMESTAMPTZ would change how they read back
(time zone, precision) and every stored hash would stop matching. These CHECK constraints give the
validation a real date type would, without touching a single stored value.

Each constraint is added NOT VALID (no row is rewritten; append-only triggers are not involved),
then validated against the existing rows. If old data does not pass, it stays NOT VALID, which
still checks every new row, and start-up logs which one.

Revision ID: 0003_date_checks
Revises: 0002_login_attempts
Create Date: 2026-12-05
"""
import sys

from alembic import op

revision = '0003_date_checks'
down_revision = '0002_login_attempts'
branch_labels = None
depends_on = None

DATE = r"^\d{4}-\d{2}-\d{2}$"
TIMESTAMP = r"^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?(Z|[+-]\d{2}:?\d{2})?$"

CHECKS = [  # (table, column, pattern)
    ("entries", "entry_date", DATE),
    ("entries", "release_on", DATE),
    ("entries", "created_at", TIMESTAMP),
    ("revisions", "created_at", TIMESTAMP),
    ("policy_versions", "created_at", TIMESTAMP),
    ("audit_log", "created_at", TIMESTAMP),
    ("users", "created_at", TIMESTAMP),
    ("users", "death_triggered_at", TIMESTAMP),
    ("death_reports", "reported_at", TIMESTAMP),
    ("death_reports", "activates_at", TIMESTAMP),
]


def _name(table, column):
    return f"ck_{table}_{column}_iso"


def upgrade() -> None:
    if op.get_bind().dialect.name != "postgresql":
        return  # SQLite would have to rebuild the append-only tables to add a CHECK; it is the test/dev database
    for table, column, pattern in CHECKS:
        name = _name(table, column)
        op.execute(f"ALTER TABLE {table} DROP CONSTRAINT IF EXISTS {name}")
        op.execute(f"ALTER TABLE {table} ADD CONSTRAINT {name} CHECK ({column} IS NULL OR {column} ~ '{pattern}') NOT VALID")
        op.execute("SAVEPOINT validate_check")
        try:
            op.execute(f"ALTER TABLE {table} VALIDATE CONSTRAINT {name}")
            op.execute("RELEASE SAVEPOINT validate_check")
        except Exception as exc:  # old rows that do not match: keep checking new rows only
            op.execute("ROLLBACK TO SAVEPOINT validate_check")
            print(f"[migrations] {name}: existing rows not validated ({type(exc).__name__}); new rows are checked",
                  file=sys.stderr, flush=True)


def downgrade() -> None:
    if op.get_bind().dialect.name != "postgresql":
        return
    for table, column, _ in CHECKS:
        op.execute(f"ALTER TABLE {table} DROP CONSTRAINT IF EXISTS {_name(table, column)}")
