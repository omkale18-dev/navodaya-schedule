import json
import threading
import unittest
from http.server import ThreadingHTTPServer
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import patch

from optimizer.service import handler_for
from test_planner import fixture, run

TOKEN = "test-scheduler-secret-32-characters"

class ServiceTests(unittest.TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1",0), handler_for(TOKEN))
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f"http://127.0.0.1:{self.server.server_port}/solve"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def request(self, token, payload):
        data = json.dumps(payload).encode()
        req = Request(self.url, data=data, headers={"Content-Type":"application/json","Authorization":"Bearer "+token})
        with urlopen(req, timeout=15) as response:
            return json.load(response)

    def test_rejects_missing_or_wrong_secret(self):
        with self.assertRaises(HTTPError) as exc:
            self.request("wrong", {"snapshot":fixture()})
        self.assertEqual(exc.exception.code,401)

    def test_authenticated_schedule_and_validation(self):
        with patch("optimizer.service.solve", side_effect=lambda snapshot, seconds: run(snapshot)):
            output = self.request(TOKEN, {"snapshot":fixture(), "seconds":10})
        self.assertIn(output["status"], {"OPTIMAL","FEASIBLE"})
        self.assertEqual(len(output["weekly_off"]),2)

    def test_rejects_invalid_request(self):
        with self.assertRaises(HTTPError) as exc:
            self.request(TOKEN, {"snapshot":{}, "seconds":999})
        self.assertEqual(exc.exception.code,422)

    def test_extended_solve_budgets_by_mode(self):
        snapshot = fixture()
        snapshot["planning_mode"] = "routine"
        with patch("optimizer.service.solve", return_value={"status": "UNKNOWN"}) as solve:
            self.assertEqual(self.request(TOKEN, {"snapshot": snapshot, "seconds": 180})["status"], "UNKNOWN")
            solve.assert_called_once_with(snapshot, 180)
            for seconds in (181, 0, True):
                with self.subTest(seconds=seconds):
                    with self.assertRaises(HTTPError) as exc:
                        self.request(TOKEN, {"snapshot": snapshot, "seconds": seconds})
                    self.assertEqual(exc.exception.code, 422)
            snapshot["planning_mode"] = "operations"
            self.assertEqual(self.request(TOKEN, {"snapshot": snapshot, "seconds": 120})["status"], "UNKNOWN")
            for mode, seconds in (("operations",121), (None,46)):
                snapshot["planning_mode"] = mode
                with self.assertRaises(HTTPError) as exc:
                    self.request(TOKEN, {"snapshot": snapshot, "seconds": seconds})
                self.assertEqual(exc.exception.code, 422)
            self.assertEqual(solve.call_count, 2)
