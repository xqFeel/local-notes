from __future__ import annotations

import sqlite3
from collections.abc import Iterator

from fastapi import Request

from app.index.builder import IndexService
from app.index.schema import connect, ensure_schema


def get_index_service(request: Request) -> IndexService:
    return request.app.state.index_service


def index_connection(request: Request) -> Iterator[sqlite3.Connection]:
    service = get_index_service(request)
    connection = connect(service.db_path)
    try:
        ensure_schema(connection)
        yield connection
    finally:
        connection.close()
