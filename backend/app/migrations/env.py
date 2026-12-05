"""Alembic environment for MMK. Runs inside init_db() (the connection is passed in), or from the
command line in backend/: ``alembic upgrade head`` / ``alembic revision --autogenerate -m "..."``."""
from alembic import context

from app import models  # noqa: F401  (register tables)
from app.config import settings
from app.db import Base, make_engine

config = context.config
target_metadata = Base.metadata


def run() -> None:
    conn = config.attributes.get("connection")
    if conn is None:  # command line: connect to DATABASE_URL
        with make_engine(settings.database_url).connect() as conn:
            _migrate(conn)
            conn.commit()
    else:
        _migrate(conn)


def _migrate(conn) -> None:
    context.configure(connection=conn, target_metadata=target_metadata, render_as_batch=True,
                      compare_type=False)
    with context.begin_transaction():
        context.run_migrations()


run()
