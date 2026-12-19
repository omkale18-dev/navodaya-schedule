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
