import argparse
import json
import sys

from .planner import solve

parser = argparse.ArgumentParser(description="Generate and validate a draft school schedule.")
parser.add_argument("snapshot", help="JSON file containing the approved scheduling inputs")
parser.add_argument("--seconds", type=int, default=30)
args = parser.parse_args()
try:
    with open(args.snapshot, encoding="utf-8") as stream:
        snapshot = json.load(stream)
    if not 1 <= args.seconds <= 600:
        raise ValueError("seconds must be between 1 and 600")
    output = solve(snapshot, args.seconds)
    print(json.dumps(output, indent=2))
    sys.exit(0 if output["status"] in {"OPTIMAL", "FEASIBLE"} else 2)
except (ValueError, KeyError, TypeError, ImportError) as exc:
    print(json.dumps({"status": "ERROR", "message": str(exc)}), file=sys.stderr)
    sys.exit(2)
