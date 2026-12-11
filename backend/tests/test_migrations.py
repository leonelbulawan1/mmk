"""The migrations build exactly the schema the models describe, and old databases are upgraded."""
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import inspect, text

from app.db import Base, make_engine, run_migrations


def test_migrations_match_the_models(tmp_path):
    eng = make_engine(f"sqlite:///{tmp_path}/m.db")
    run_migrations(eng)
    with eng.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn), Base.metadata)
    assert diff == [], f"models changed without a migration: run `alembic revision --autogenerate` ({diff})"


def test_a_database_from_before_migrations_is_upgraded(tmp_path):
    eng = make_engine(f"sqlite:///{tmp_path}/old.db")
    with eng.begin() as conn:  # an early-2026 database: no alembic_version, users without the newer columns
        conn.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY, role VARCHAR(20), email VARCHAR(320), "
                          "display_name VARCHAR(120), password_hash VARCHAR(255), created_at VARCHAR(40))"))
        conn.execute(text("INSERT INTO users (role, email, display_name, password_hash, created_at) "
                          "VALUES ('owner', 'old@example.com', 'Old Owner', 'x', '2026-01-01T00:00:00+00:00')"))
    run_migrations(eng)
    run_migrations(eng)  # a second start changes nothing
    cols = {c["name"] for c in inspect(eng).get_columns("users")}
    assert {"first_name", "email_verified_at", "token_version"} <= cols
    with eng.connect() as conn:
        assert conn.execute(text("SELECT version_num FROM alembic_version")).scalar() == "0004_letter_release_time"
        # accounts from before email verification count as verified
        assert conn.execute(text("SELECT email_verified_at FROM users")).scalar() == "2026-01-01T00:00:00+00:00"
    assert "login_attempts" in inspect(eng).get_table_names()
