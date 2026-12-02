"""The unified runner must never select another listening port or stop a service."""
import http.server
import socket
import unittest
from unittest.mock import Mock, patch

from scripts import check


class DeliveryRunnerTest(unittest.TestCase):
    def test_legacy_ephemeral_fixture_uses_only_port_8000(self):
        handler = object()
        with patch.object(http.server.ThreadingHTTPServer, "__init__", return_value=None) as initialize:
            check.SinglePortHTTPServer(("127.0.0.1", 0), handler)
        initialize.assert_called_once_with(("127.0.0.1", 8000), handler)

    def test_other_hosts_and_ports_are_rejected_without_binding(self):
        for address in (("0.0.0.0", 0), ("127.0.0.1", 8001)):
            with self.subTest(address=address), self.assertRaisesRegex(ValueError, "8000"):
                check.SinglePortHTTPServer(address, object())

    def test_occupied_port_fails_without_taking_control(self):
        connection = Mock()
        with patch.object(socket, "create_connection", return_value=connection), \
             self.assertRaisesRegex(RuntimeError, "in use"):
            check.require_free_test_port()
        connection.close.assert_called_once_with()

    def test_network_timeout_is_not_mistaken_for_a_free_port(self):
        with patch.object(socket, "create_connection", side_effect=TimeoutError()), \
             self.assertRaisesRegex(RuntimeError, "Cannot verify"):
            check.require_free_test_port()

    def test_python_discovery_uses_disposable_account_and_model_storage(self):
        stores = []

        def discover(*args, **kwargs):
            from lab import auth

            stores.append((auth.AUTH_DB, auth.USER_ROOT))
            return unittest.TestSuite([unittest.FunctionTestCase(lambda: None)])

        with (
            patch.object(check, "require_free_test_port"),
            patch.object(unittest.defaultTestLoader, "discover", side_effect=discover),
        ):
            self.assertTrue(check.run_python("test_*.py"))
        database, users = stores[0]
        self.assertEqual(users.parent, database.parent)
        self.assertNotIn(check.ROOT, database.parents)
        self.assertFalse(database.parent.exists())

    def test_node_only_does_not_probe_or_start_a_server(self):
        with patch.object(check, "run_python") as python_checks, \
             patch.object(check, "resolve_node", return_value="node"), \
             patch.object(check, "run_node", return_value=True):
            self.assertEqual(check.main(["--node-only"]), 0)
        python_checks.assert_not_called()


if __name__ == "__main__":
    unittest.main()
