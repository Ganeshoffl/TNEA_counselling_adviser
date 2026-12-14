#!/usr/bin/env bash
# Asserts the Python and JavaScript engines produce identical recommendations.
#
# The engine exists twice: Python backs the documented API, JavaScript lets the app
# run with no server on static hosting. This check is what stops the two drifting.
# Exit codes: 0=agree, 1=disagree, 2=skipped/inconclusive (missing tools/data).
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY="${PYTHON:-python}"
if ! command -v "$PY" >/dev/null 2>&1; then
  PY="$ROOT/.venv/bin/python"
fi
PROFILES="$ROOT/scripts/parity_profiles.json"

# Check for required artifacts first; exit with code 2 if they are missing.
if [[ ! -f "$ROOT/frontend/public/data/colleges.json" ]]; then
  echo "  SKIP  static bundle missing (run: python scripts/build_static_bundle.py)"
  exit 2
fi

if ! command -v node >/dev/null 2>&1; then
  echo "  SKIP  node not available"
  exit 2
fi

# Run the Python engine; exit non-zero on fatal failure (not configuration).
if ! "$PY" "$ROOT/scripts/parity_py.py" "$PROFILES" > /tmp/parity-py.json 2>/dev/null; then
  echo "  FAIL  python engine run failed"; exit 1
fi

# Run the JavaScript engine; exit non-zero on fatal failure.
if ! node "$ROOT/scripts/parity_js.mjs" "$PROFILES" > /tmp/parity-js.json 2>/dev/null; then
  echo "  FAIL  javascript engine run failed"; exit 1
fi

# Compare the two outputs.
"$PY" "$ROOT/scripts/parity_diff.py" /tmp/parity-py.json /tmp/parity-js.json
RESULT=$?
if [[ $RESULT -eq 0 ]]; then
  echo "  PASS  Python and JavaScript engines agree exactly"
  exit 0
elif [[ $RESULT -eq 1 ]]; then
  echo "  FAIL  Python and JavaScript engines disagree"
  exit 1
else
  echo "  SKIP  comparison could not be performed"
  exit 2
fi