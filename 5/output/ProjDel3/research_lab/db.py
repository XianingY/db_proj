"""Connection and one-time, non-destructive initialization."""
import os
import re
from contextlib import suppress
from pathlib import Path

import psycopg
from psycopg import sql
from psycopg.rows import dict_row

from .service import TABLES

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SCHEMA = 'research_lab_del3'


def connect(dsn=None, schema=None):
    schema = schema or os.environ.get('LAB_SCHEMA', DEFAULT_SCHEMA)
    if not re.fullmatch(r'[a-z][a-z0-9_]{0,62}', schema):
        raise ValueError('schema 必须由小写英文、数字和下划线组成，以字母开头')
    conn = psycopg.connect(dsn or os.environ.get('LAB_DSN', 'dbname=postgres'),
                           autocommit=True, row_factory=dict_row)
    try:
        # One round-trip instead of two SET statements. set_config(..., false)
        # is session-scoped and equivalent to SET for this connection; schema
        # was already restricted to [a-z0-9_] above, so binding it is safe.
        # A persistent connection pool is deliberately NOT introduced: the web
        # layer closes its connection per request, and test_web asserts that no
        # PostgreSQL sessions accumulate after API calls.
        conn.execute(
            "SELECT set_config('TimeZone', 'Asia/Shanghai', false), "
            "set_config('search_path', %s, false)", (schema,))
    except BaseException:
        # A failure in session setup must not leave an open connection behind;
        # web requests create one connection each, so leaks accumulate quickly.
        with suppress(Exception):
            conn.close()
        raise
    return conn


def initialize(conn, schema):
    """Only create an absent named schema, never reset existing data."""
    if not re.fullmatch(r'[a-z][a-z0-9_]{0,62}', schema):
        raise ValueError('非法 schema 名称')
    with conn.transaction():
        conn.execute('SELECT pg_advisory_xact_lock(1717, 3)')
        exists = conn.execute('SELECT 1 FROM pg_namespace WHERE nspname=%s', (schema,)).fetchone()
        if exists:
            raise ValueError(f'schema {schema} 已存在，初始化不会覆盖；请直接启动或换一个新名称')
        conn.execute(sql.SQL('CREATE SCHEMA {}').format(sql.Identifier(schema)))
        conn.execute(sql.SQL('SET LOCAL search_path TO {}').format(sql.Identifier(schema)))
        for name in ['01_create_tables.sql', '02_integrity.sql', '03_sample_data.sql',
                     '05_views.sql']:
            source = (ROOT / 'SQL' / name).read_text(encoding='utf-8')
            # The standalone seed is transactional; run inside this one outer transaction.
            if name == '03_sample_data.sql':
                source = re.sub(r'^\s*(BEGIN|COMMIT)\s*;\s*$', '', source,
                                flags=re.MULTILINE | re.IGNORECASE)
            conn.execute(source)
        conn.execute('SELECT lab_assert_integrity()')
        conn.execute('SET CONSTRAINTS ALL IMMEDIATE')
    conn.execute(sql.SQL('SET search_path TO {}').format(sql.Identifier(schema)))


def check_ready(conn):
    rows = conn.execute("""
        SELECT c.table_name, c.column_name
        FROM information_schema.columns c
        JOIN information_schema.tables t USING (table_catalog, table_schema, table_name)
        WHERE c.table_schema = current_schema() AND t.table_type = 'BASE TABLE'
          AND c.table_name = ANY(%s)
    """, (list(TABLES),))
    columns = {table: set() for table in TABLES}
    for row in rows:
        columns[row['table_name']].add(row['column_name'])
    missing = [table for table, (_, _, fields) in TABLES.items()
               if not fields.keys() <= columns[table]]
    if len(missing) == len(TABLES) and not any(columns.values()):
        raise ValueError('数据库尚未初始化，请先运行 python app.py --init')
    if missing:
        raise ValueError('数据库结构不完整，缺少表或字段：' + '、'.join(missing))
    if not conn.execute(
        "SELECT to_regprocedure('lab_assert_integrity()') IS NOT NULL AS installed"
    ).fetchone()['installed']:
        raise ValueError('数据库缺少第三阶段完整性检查，请使用新 schema 初始化')
