"""Reuse MySQL connections for short request transactions.

Opening a connection per request used up the client ports under sustained load. close()
on a pooled connection rolls back and keeps it for the next caller.

Only for code that leaves no session state behind: a caller that runs SET SESSION, takes
named locks or creates temporary tables must use repositories.mysql.open_connection.
AEGIS_MYSQL_POOL_SIZE is the number of idle connections kept per option set (default 20,
0 turns reuse off). The pool never makes a caller wait, so nested borrows cannot block.
"""
import os
import threading

import pymysql
from dbutils.pooled_db import PooledDB

DEFAULT_SIZE = 20
_POOLS = {}
_LOCK = threading.Lock()


class _NoTransparentRetry(Exception):
    """Never raised. DBUtils would otherwise reconnect and rerun a failed statement,
    which outside an explicit begin() silently drops the earlier part of a transaction."""


def pool_size():
    return max(int(os.environ.get('AEGIS_MYSQL_POOL_SIZE', DEFAULT_SIZE)), 0)


def connect(**options):
    """Like pymysql.connect(**options); the caller still commits, rolls back and closes."""
    size = pool_size()
    if not size:
        return pymysql.connect(**options)
    # The process id keeps a forked worker from sharing its parent's sockets.
    key = (os.getpid(), size) + tuple(sorted((name, repr(value)) for name, value in options.items()))
    with _LOCK:
        pool = _POOLS.get(key)
        if pool is None:
            # ping=1: a connection that died while idle is reopened when it is borrowed.
            pool = _POOLS[key] = PooledDB(pymysql, mincached=0, maxcached=size, maxconnections=0,
                                          reset=True, ping=1, failures=_NoTransparentRetry, **options)
    return pool.connection(shareable=False)


def close_all():
    """Close the idle connections (tests, shutdown)."""
    with _LOCK:
        pools = list(_POOLS.values())
        _POOLS.clear()
    for pool in pools:
        pool.close()
