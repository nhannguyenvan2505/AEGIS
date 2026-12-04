"""Connection reuse rules, with a stand-in for the server."""
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

import pymysql

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import mysql_pool  # noqa: E402


class FakeConnection:
    def __init__(self, **options):
        self.calls, self.alive, self.closed, self.fail = [], True, False, None

    def ping(self, reconnect=False):
        if not self.alive:
            raise pymysql.err.OperationalError(2013, 'gone')

    def begin(self):
        self.calls.append('begin')

    def commit(self):
        self.calls.append('commit')

    def rollback(self):
        self.calls.append('rollback')

    def close(self):
        self.closed = True

    def cursor(self, *args):
        return FakeCursor(self)


class FakeCursor:
    def __init__(self, connection):
        self.connection = connection

    def execute(self, sql, params=None):
        self.connection.calls.append(sql)
        if self.connection.fail:
            raise self.connection.fail

    def close(self):
        pass


class PoolTests(unittest.TestCase):
    def setUp(self):
        self.opened = []

        def create(**options):
            connection = FakeConnection(**options)
            self.opened.append(connection)
            return connection

        patcher = patch.object(pymysql, 'connect', create)
        patcher.start()
        self.addCleanup(patcher.stop)
        environment = patch.dict(os.environ, {'AEGIS_MYSQL_POOL_SIZE': '2'})
        environment.start()
        self.addCleanup(environment.stop)
        mysql_pool.close_all()
        self.addCleanup(mysql_pool.close_all)

    def test_a_returned_connection_is_rolled_back_and_reused(self):
        first = mysql_pool.connect(host='a')
        first.cursor().execute('INSERT unfinished')
        first.close()
        mysql_pool.connect(host='a').close()
        self.assertEqual(len(self.opened), 1)
        self.assertEqual(self.opened[0].calls[:2], ['INSERT unfinished', 'rollback'])
        self.assertFalse(self.opened[0].closed)

    def test_different_options_and_nested_borrows_get_their_own_connection(self):
        borrowed = [mysql_pool.connect(host='a'), mysql_pool.connect(host='a'),
                    mysql_pool.connect(host='a'), mysql_pool.connect(host='b')]
        self.assertEqual(len(self.opened), 4)  # more than the pool size, and nothing waited
        for connection in borrowed:
            connection.close()
        self.assertEqual([c.closed for c in self.opened], [False, False, True, False])

    def test_a_failed_statement_is_reported_and_not_run_again(self):
        connection = mysql_pool.connect(host='a')
        self.opened[0].fail = pymysql.err.OperationalError(1205, 'lock wait timeout')
        with self.assertRaises(pymysql.err.OperationalError):
            connection.cursor().execute('UPDATE once')
        connection.close()
        self.assertEqual(len(self.opened), 1)
        self.assertEqual(self.opened[0].calls.count('UPDATE once'), 1)

    def test_a_connection_that_died_while_idle_is_replaced(self):
        mysql_pool.connect(host='a').close()
        self.opened[0].alive = False
        connection = mysql_pool.connect(host='a')
        connection.cursor().execute('SELECT 1')
        connection.close()
        self.assertEqual(len(self.opened), 2)
        self.assertIn('SELECT 1', self.opened[1].calls)

    def test_size_zero_turns_reuse_off(self):
        with patch.dict(os.environ, {'AEGIS_MYSQL_POOL_SIZE': '0'}):
            mysql_pool.connect(host='a').close()
            mysql_pool.connect(host='a').close()
        self.assertEqual([c.closed for c in self.opened], [True, True])


if __name__ == '__main__':
    unittest.main()
