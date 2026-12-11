"""letters: optional release time

Revision ID: 0004_letter_release_time
Revises: 0003_date_checks
Create Date: 2026-12-11 15:30:00

A letter that opens on a date may also name a time of day ("HH:MM", in the app's time zone), as in the
prototype's Write Letter screen ("Set recipient and time"). The column is empty for every existing
letter, which keeps opening at the start of its day, and their hashes do not change (the time is part
of a letter's hash only when it is set).
"""
from alembic import op
import sqlalchemy as sa


revision = '0004_letter_release_time'
down_revision = '0003_date_checks'
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    columns = {c["name"] for c in sa.inspect(bind).get_columns("entries")}
    if "release_time" not in columns:  # a database brought up the old way may have it already
        with op.batch_alter_table("entries", schema=None) as batch_op:
            batch_op.add_column(sa.Column("release_time", sa.String(length=5), nullable=True))
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE entries DROP CONSTRAINT IF EXISTS ck_entries_release_time")
        op.execute("ALTER TABLE entries ADD CONSTRAINT ck_entries_release_time "
                   "CHECK (release_time IS NULL OR release_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') NOT VALID")
        op.execute("ALTER TABLE entries VALIDATE CONSTRAINT ck_entries_release_time")


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE entries DROP CONSTRAINT IF EXISTS ck_entries_release_time")
    with op.batch_alter_table("entries", schema=None) as batch_op:
        batch_op.drop_column("release_time")
