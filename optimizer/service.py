"""Private HTTP adapter for the CP-SAT engine. No database access.

Deploy behind HTTPS with an ingress time/size limit. The app authenticates
school admins separately. This service accepts only the app's shared secret.
"""
import hmac
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import BoundedSemaphore

from .planner import solve

MAX_REQUEST_BYTES = 2_000_000
MAX_CONCURRENT = 1
MAX_SOLVE_SECONDS = 45
MAX_ROUTINE_SOLVE_SECONDS = 180
MAX_OPERATIONS_SOLVE_SECONDS = 120


def handler_for(secret):
    if len(secret) < 32:
        raise ValueError("SCHEDULER_TOKEN must be at least 32 characters")
    capacity = BoundedSemaphore(MAX_CONCURRENT)

    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(55)

        def log_message(self, *_args):
            # Do not log request paths, credentials or school snapshots.
            pass

        def send_json(self, status, data):
            body = json.dumps(data, separators=(",", ":")).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path == "/health":
                self.send_json(200, {"status": "ok"})
            else:
                self.send_json(404, {"message": "Not found"})

        def do_POST(self):
            if self.path != "/solve":
                return self.send_json(404, {"message": "Not found"})
            if not hmac.compare_digest(self.headers.get("Authorization", "").encode(),
                                       ("Bearer " + secret).encode()):
                return self.send_json(401, {"message": "Unauthorized"})
            if self.headers.get_content_type() != "application/json":
                return self.send_json(415, {"message": "JSON required"})
            try:
                size = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                return self.send_json(400, {"message": "Invalid content length"})
            if not 0 < size <= MAX_REQUEST_BYTES:
                return self.send_json(413, {"message": "Invalid request size"})
            if not capacity.acquire(blocking=False):
                return self.send_json(503, {"message": "Scheduler is busy; try again"})
            try:
                payload = json.loads(self.rfile.read(size))
                if not isinstance(payload, dict) or not isinstance(payload.get("snapshot"), dict):
                    raise ValueError("Invalid scheduling snapshot")
                snapshot = payload["snapshot"]
                max_seconds = MAX_ROUTINE_SOLVE_SECONDS if snapshot.get("planning_mode") == "routine" else MAX_OPERATIONS_SOLVE_SECONDS if snapshot.get("planning_mode") == "operations" else MAX_SOLVE_SECONDS
                seconds = payload.get("seconds", 30)
                if type(seconds) is not int or not 1 <= seconds <= max_seconds:
                    raise ValueError("Invalid solve time")
                for key, limit in (("calendar", 32), ("teachers", 150), ("groups", 200),
                                   ("subjects", 150), ("activities", 2000)):
                    if not isinstance(snapshot.get(key), list) or len(snapshot[key]) > limit:
                        raise ValueError(f"Invalid or oversized {key}")
                status, output = 200, solve(snapshot, seconds)
            except (ValueError, KeyError, TypeError, IndexError, OverflowError) as exc:
                status, output = 422, {"message": str(exc)[:500]}
            except Exception:
                status, output = 500, {"message": "Scheduler failed; no schedule was saved"}
            finally:
                # Release the solver slot before the client can receive a
                # completed response and submit its next request.
                capacity.release()
            try:
                self.send_json(status, output)
            except (BrokenPipeError, ConnectionResetError, TimeoutError):
                # The caller disconnected; the solver slot is already released.
                pass

    return Handler


def main():
    # Fail at startup rather than accepting requests with a missing solver.
    from ortools.sat.python import cp_model  # noqa: F401
    secret = os.environ.get("SCHEDULER_TOKEN", "")
    server = ThreadingHTTPServer((os.environ.get("SCHEDULER_HOST", "0.0.0.0"),
                                 int(os.environ.get("PORT", "8080"))), handler_for(secret))
    server.serve_forever()


if __name__ == "__main__":
    main()
