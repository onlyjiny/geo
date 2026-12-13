from contextlib import contextmanager
from pathlib import Path

import psycopg
from psycopg.rows import dict_row

from . import config

DB_DIR = Path(__file__).resolve().parents[2] / "db"


def connect() -> psycopg.Connection:
    if not config.DATABASE_URL:
        raise SystemExit("DATABASE_URL is not set (see .env.example)")
    # prepare_threshold=None: no server-side prepared statements, required behind
    # Neon's pooled (pgbouncer transaction mode) connection string.
    return psycopg.connect(config.DATABASE_URL, row_factory=dict_row, autocommit=True, prepare_threshold=None)


@contextmanager
def conn():
    c = connect()
    try:
        yield c
    finally:
        c.close()


def init_db(seed: bool = True) -> None:
    with conn() as c:
        c.execute((DB_DIR / "schema.sql").read_text(encoding="utf-8"))
        if seed:
            c.execute((DB_DIR / "seed.sql").read_text(encoding="utf-8"))


def audit(c: psycopg.Connection, actor: str, action: str, detail: dict) -> None:
    from psycopg.types.json import Jsonb

    c.execute(
        "insert into audit_log (actor, action, detail) values (%s, %s, %s)",
        (actor, action, Jsonb(detail)),
    )
