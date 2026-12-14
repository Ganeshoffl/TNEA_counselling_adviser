#!/usr/bin/env bash
# End-to-end verification: boots the API, exercises every endpoint, checks the
# engine against the raw official figures, runs the permanent regression test
# suites (Python + JavaScript), asserts Python/JS parity, then shuts down.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY="${PYTHON:-python}"
if ! command -v "$PY" >/dev/null 2>&1; then
  PY="$ROOT/.venv/bin/python"
fi
PORT="${API_PORT:-8000}"
BASE="http://127.0.0.1:${PORT}"
LOG="$ROOT/tnea-verify.log"
REC_OUT="$ROOT/tnea-rec.json"

pass=0
fail=0
skip=0

check() {
  local label="$1" condition="$2"
  if [[ "$condition" == "1" ]]; then
    echo "  PASS  $label"
    pass=$((pass + 1))
  elif [[ "$condition" == "2" ]]; then
    echo "  SKIP  $label"
    skip=$((skip + 1))
  else
    echo "  FAIL  $label"
    fail=$((fail + 1))
  fi
}

# Guard: never allow a check to silently pass on a skipped condition.
assert_not_skipped() {
  local label="$1" exit_code="$2"
  if [[ "$exit_code" -eq 2 ]]; then
    echo "  FAIL  $label (required check was skipped)"
    fail=$((fail + 1))
    return
  fi
  if [[ "$exit_code" -ne 0 ]]; then
    echo "  FAIL  $label (exit code $exit_code)"
    fail=$((fail + 1))
    return
  fi
  echo "  PASS  $label"
  pass=$((pass + 1))
}

cd "$ROOT/backend"
"$PY" -m uvicorn app.main:app --host 127.0.0.1 --port "$PORT" >"$LOG" 2>&1 &
SERVER_PID=$!
trap 'kill $SERVER_PID 2>/dev/null' EXIT

for _ in $(seq 1 40); do
  if curl -sf --max-time 3 "$BASE/api/health" >/dev/null 2>&1; then break; fi
  sleep 0.5
done

if ! curl -sf --max-time 5 "$BASE/api/health" >/dev/null 2>&1; then
  echo "Server failed to start. Log:"
  tail -30 "$LOG"
  exit 1
fi

echo "== endpoints =="

HEALTH=$(curl -s --max-time 10 "$BASE/api/health")
check "/api/health reports 422 colleges" \
  "$(echo "$HEALTH" | grep -c '"colleges_loaded":422')"

META=$(curl -s --max-time 10 "$BASE/api/meta")
check "/api/meta admission year is 2026" "$(echo "$META" | grep -c '"admission_year":2026')"
check "/api/meta publishes scoring weights" "$(echo "$META" | grep -c 'placement_median_salary')"
check "/api/meta lists official rounds" "$(echo "$META" | grep -c 'rounds_with_official_data')"

BRANCHES=$(curl -s --max-time 10 "$BASE/api/branches")
check "/api/branches returns branch names" "$(echo "$BRANCHES" | grep -c 'COMPUTER SCIENCE AND ENGINEERING')"

MODES=$(curl -s --max-time 10 "$BASE/api/modes")
check "/api/modes cites Accept and Upward" "$(echo "$MODES" | grep -c 'Accept and Upward')"

COLLEGES=$(curl -s --max-time 20 "$BASE/api/colleges?limit=5")
check "/api/colleges returns ranked colleges" "$(echo "$COLLEGES" | grep -c 'quality_score')"

DETAIL=$(curl -s --max-time 10 "$BASE/api/colleges/2006")
check "/api/colleges/2006 is PSG College of Technology" "$(echo "$DETAIL" | grep -c 'PSG College of Technology')"

MISSING=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$BASE/api/colleges/999999")
check "unknown college code returns 404" "$([[ "$MISSING" == "404" ]] && echo 1 || echo 0)"

echo "== validation =="

BAD_COMMUNITY=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -X POST "$BASE/api/recommend" \
  -H 'Content-Type: application/json' \
  -d '{"cutoff_mark":190,"rank":100,"community":"XYZ","current_round":2}')
check "invalid community rejected (422)" "$([[ "$BAD_COMMUNITY" == "422" ]] && echo 1 || echo 0)"

BAD_ROUND=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -X POST "$BASE/api/recommend" \
  -H 'Content-Type: application/json' \
  -d '{"cutoff_mark":190,"rank":100,"community":"OC","current_round":9}')
check "invalid round rejected (422)" "$([[ "$BAD_ROUND" == "422" ]] && echo 1 || echo 0)"

BAD_MARK=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -X POST "$BASE/api/recommend" \
  -H 'Content-Type: application/json' \
  -d '{"cutoff_mark":250,"rank":100,"community":"OC","current_round":2}')
check "cutoff mark above 200 rejected (422)" "$([[ "$BAD_MARK" == "422" ]] && echo 1 || echo 0)"

echo "== recommendation =="

curl -s --max-time 90 -X POST "$BASE/api/recommend" \
  -H 'Content-Type: application/json' \
  -d '{"cutoff_mark":190.0,"rank":12000,"community":"MBC","current_round":2,"current_college_code":1419,"current_branch_code":"EC","limit":3}' \
  -o "$REC_OUT"

REC_OUT="$REC_OUT" "$PY" - <<'PYCHECK'
import json, os, sys

with open(os.environ['REC_OUT']) as fh:
    r = json.load(fh)

problems = []

for mode in ('safe', 'optimal', 'risk'):
    block = r['modes'][mode]
    if 'verdict' not in block or 'options' not in block:
        problems.append(f'{mode} block malformed')
    for option in block['options']:
        adm = option['admission']
        if not 0.0 <= adm['probability'] <= 1.0:
            problems.append(f"{mode}: probability out of range {adm['probability']}")
        if adm.get('seats_vacant_entering_round') == 0 and adm['probability'] > 0:
            problems.append(f"{mode}: zero vacancy but non-zero probability")
        q = option['quality']
        if q['quality_score'] is None:
            problems.append(f"{mode}: unscorable college appeared in a ranked mode")
        for comp in q['components']:
            if comp['available'] and comp['component'] == 'placement_median_salary':
                if not comp.get('source_url'):
                    problems.append(f"{mode}: placement figure without a source link")

for option in r['modes']['safe']['options']:
    if option['admission']['probability'] < 0.80:
        problems.append('safe option below 0.80')
for option in r['modes']['risk']['options']:
    if option['admission']['probability'] >= 0.45:
        problems.append('risk option at or above 0.45')

safe_scores = [o['quality']['quality_score'] for o in r['modes']['safe']['options']]
if safe_scores != sorted(safe_scores, reverse=True):
    problems.append('safe options not ordered by quality')

if r['current_allotment']['college_code'] != 1419:
    problems.append('current allotment not echoed back')
if not r['disclaimer']:
    problems.append('missing disclaimer')

print('  PASS  recommendation payload is internally consistent' if not problems else '')
for p in problems:
    print(f'  FAIL  {p}')
sys.exit(1 if problems else 0)
PYCHECK
check "recommendation payload consistent" "$([[ $? == 0 ]] && echo 1 || echo 0)"

echo "== data confidence grades =="

"$PY" - <<'PYGRADE'
import json, sys

colleges = json.load(open('app/data/colleges.json'))
meta = colleges['meta']
problems = []

counts = meta['data_confidence_counts']
legend = meta['data_confidence_legend']

for grade in ('A', 'S', 'B', 'U'):
    if grade not in legend:
        problems.append(f'legend missing grade {grade}')

if counts.get('S', 0) == 0:
    problems.append('no grade S colleges were produced')

for college in colleges['colleges']:
    grade = college['data_confidence']
    placement = college.get('placement')
    infra = college.get('infrastructure')

    if grade == 'A':
        if not placement or placement.get('hosted_by') != 'ministry':
            problems.append(f"{college['college_code']}: grade A without Ministry-hosted placement")
    elif grade == 'S':
        if not placement:
            problems.append(f"{college['college_code']}: grade S without placement data")
        else:
            if placement.get('hosted_by') != 'institution':
                problems.append(f"{college['college_code']}: grade S not marked institution-hosted")
            if not placement.get('provenance_caveat'):
                problems.append(f"{college['college_code']}: grade S placement lacks a provenance caveat")
            if not placement.get('source_url'):
                problems.append(f"{college['college_code']}: grade S placement lacks a source link")
            if placement.get('disclosure_year') not in (2025, 2026):
                problems.append(f"{college['college_code']}: grade S disclosure year not 2025/2026")
        if infra and not infra.get('provenance_caveat'):
            problems.append(f"{college['college_code']}: grade S infrastructure lacks a provenance caveat")
    elif grade in ('B', 'U'):
        if placement:
            problems.append(f"{college['college_code']}: grade {grade} must not carry placement figures")

    if grade in ('A', 'S', 'B') and not college['recommendable']:
        problems.append(f"{college['college_code']}: grade {grade} should be recommendable")
    if grade == 'U' and college['recommendable']:
        problems.append(f"{college['college_code']}: grade U must not be recommendable")

for p in problems[:12]:
    print(f'  FAIL  {p}')
if not problems:
    print(f"  PASS  grades consistent (A={counts.get('A')} S={counts.get('S')} "
          f"B={counts.get('B')} U={counts.get('U')})")
sys.exit(1 if problems else 0)
PYGRADE
check "confidence grades consistent" "$([[ $? == 0 ]] && echo 1 || echo 0)"

echo "== self-hosted sources are institution-owned =="

"$PY" - <<'PYSELF'
import json, sys, urllib.parse

doc = json.load(open('../data-sources/parsed/self_hosted_sources.json'))
problems = []

for college, meta in doc['sources'].items():
    host = (urllib.parse.urlparse(meta['source_url']).hostname or '').lower()
    if host != meta.get('source_host', ''):
        problems.append(f'{college}: recorded host does not match the URL')
    if meta.get('rankings_year') not in (2025, 2026):
        problems.append(f"{college}: year {meta.get('rankings_year')} not accepted")
    if not meta.get('institute_id', '').startswith('IR-E-'):
        problems.append(f"{college}: id {meta.get('institute_id')} is not an Engineering submission")
    if meta.get('provenance') != 'self_hosted_by_institution':
        problems.append(f'{college}: provenance not recorded as self-hosted')
    for banned in ('scribd', 'notopedia', 'amazonaws', 'cloudfront', 'filesusr', 'storyblok', 'ctfassets'):
        if banned in host:
            problems.append(f'{college}: host {host} is a third-party aggregator')

for p in problems[:12]:
    print(f'  FAIL  {p}')
if not problems:
    print(f"  PASS  {len(doc['sources'])} self-hosted sources are institution-owned and correctly typed")
    sys.exit(0)
sys.exit(1)
PYSELF
check "self-hosted sources are institution-owned" "$([[ $? == 0 ]] && echo 1 || echo 0)"

echo "== engine vs raw official data =="

"$PY" - <<'PYRAW'
import json, sys
sys.path.insert(0, '.')
from app.data_store import get_store
from app import probability as prob

store = get_store()
raw = json.load(open('app/data/cutoffs.json'))
target = next(
    rec for rec in raw['records']
    if rec['college_code'] == 2 and rec['branch_code'] == 'AP'
    and rec['community'] == 'MBC' and rec['round'] == 2
)
est = prob.estimate(store, 2, 'AP', 'MBC', 12000, 2)

problems = []
if est['closing_rank'] != target['closing_rank']:
    problems.append('closing rank does not match the official file')
if est['opening_rank'] != target['opening_rank']:
    problems.append('opening rank does not match the official file')
if est['seats_allotted_in_evidence_round'] != target['seats_allotted']:
    problems.append('allotted seat count does not match the official file')

if est['probability'] < 0.9:
    problems.append('rank far ahead of closing rank did not yield a high probability')

low = prob.estimate(store, 2, 'AP', 'MBC', 400000, 2)
if low['probability'] > 0.05:
    problems.append('rank far behind closing rank did not yield a low probability')

zero = prob.estimate(store, 2, 'AP', 'MBC', 1, 3)
if zero and zero['seats_vacant_entering_round'] == 0 and zero['probability'] != 0.0:
    problems.append('zero vacancy did not force probability to zero')

for p in problems:
    print(f'  FAIL  {p}')
if not problems:
    print('  PASS  engine figures match the official allotment file exactly')
sys.exit(1 if problems else 0)
PYRAW
check "engine matches raw official data" "$([[ $? == 0 ]] && echo 1 || echo 0)"

echo "== permanent Python regression tests (C1-C6, H3, H4, confirmation options, choice order) =="
PY_TEST_OUTPUT=$("$PY" -m pytest "$ROOT/tests/test_engine_regression.py" "$ROOT/tests/test_confirmation_options.py" "$ROOT/tests/test_choice_order_engine.py" -q 2>&1)
PY_TEST_EXIT=$?
echo "$PY_TEST_OUTPUT"
# Parse the actual skip count from the pytest summary line, e.g. "63 passed, 1 skipped".
# Do not fail on a test name that merely contains the word "skipped".
skipped_count=$(echo "$PY_TEST_OUTPUT" | grep -oE '[0-9]+ skipped' | grep -oE '[0-9]+' | tr -d '[:space:]' || echo 0)
# If the grep pattern didn't match, skipped_count defaults to 0 (no skip detected).
# If the pytest exit is non-zero for any other reason, that is caught below.
if [[ "$PY_TEST_EXIT" -ne 0 ]]; then
  echo "  FAIL  Python regression tests (exit code $PY_TEST_EXIT)"
  fail=$((fail + 1))
elif [[ "$skipped_count" -gt 0 ]]; then
  echo "  FAIL  Python regression tests ($skipped_count skipped tests detected — required check)"
  fail=$((fail + 1))
else
  echo "  PASS  Python regression tests"
  pass=$((pass + 1))
fi

echo "== permanent JavaScript regression tests (C1-C6, H3, H4, confirmation options, choice order) =="
if command -v node >/dev/null 2>&1; then
  JS_TEST_OUTPUT=$(node --test "$ROOT/tests/test_engine_regression.mjs" "$ROOT/tests/test_confirmation_options.mjs" "$ROOT/tests/test_choice_order_engine.mjs" 2>&1)
  JS_TEST_EXIT=$?
  echo "$JS_TEST_OUTPUT"
  # Parse JavaScript test summary — supports both Vitest-style (ℹ) and TAP-style (#) output.
  # Vitest:  ℹ tests 54 / ℹ pass 54 / ℹ skipped 0 / ℹ todo 0
  # TAP:     # tests 54 / # pass 54 / # skipped 0 / # todo 0

  # Detect which format is used
  if echo "$JS_TEST_OUTPUT" | grep -qE 'ℹ tests'; then
    # --- Vitest-style summary ---
    skipped_count=$(echo "$JS_TEST_OUTPUT" | grep -oE 'ℹ skipped [0-9]+' | grep -oE '[0-9]+' | tr -d '[:space:]' || echo 0)
    todo_count=$(echo "$JS_TEST_OUTPUT" | grep -oE 'ℹ todo [0-9]+' | grep -oE '[0-9]+' | tr -d '[:space:]' || echo 0)
    pass_count=$(echo "$JS_TEST_OUTPUT" | grep -oE 'ℹ pass [0-9]+' | grep -oE '[0-9]+' | tr -d '[:space:]' || echo 0)
    fail_count=$(echo "$JS_TEST_OUTPUT" | grep -oE 'ℹ fail [0-9]+' | grep -oE '[0-9]+' | tr -d '[:space:]' || echo 0)
    test_count=$(echo "$JS_TEST_OUTPUT" | grep -oE 'ℹ tests [0-9]+' | grep -oE '[0-9]+' | tr -d '[:space:]' || echo 0)
  else
    # --- TAP-style summary (# tests N / # pass N / # skipped N / # todo N) ---
    skipped_count=$(echo "$JS_TEST_OUTPUT" | grep -oE '# skipped [0-9]+' | grep -oE '[0-9]+' | tr -d '[:space:]' || echo 0)
    todo_count=$(echo "$JS_TEST_OUTPUT" | grep -oE '# todo [0-9]+' | grep -oE '[0-9]+' | tr -d '[:space:]' || echo 0)
    pass_count=$(echo "$JS_TEST_OUTPUT" | grep -oE '# pass [0-9]+' | grep -oE '[0-9]+' | tr -d '[:space:]' || echo 0)
    fail_count=$(echo "$JS_TEST_OUTPUT" | grep -oE '# fail [0-9]+' | grep -oE '[0-9]+' | tr -d '[:space:]' || echo 0)
    test_count=$(echo "$JS_TEST_OUTPUT" | grep -oE '# tests [0-9]+' | grep -oE '[0-9]+' | tr -d '[:space:]' || echo 0)
  fi

  # Validate summary is well-formed: at minimum we must extract a test count,
  # and the extracted counts must be consistent (pass + fail + skipped + todo = test_count approximately).
  if [[ "$test_count" -eq 0 ]]; then
    echo "  FAIL  JavaScript regression tests (malformed or missing summary)"
    fail=$((fail + 1))
  elif [[ "$fail_count" -gt 0 || "$skipped_count" -gt 0 || "$todo_count" -gt 0 ]]; then
    echo "  FAIL  JavaScript regression tests (failed=$fail_count skipped=$skipped_count todo=$todo_count — required check)"
    fail=$((fail + 1))
  elif [[ $JS_TEST_EXIT -ne 0 ]]; then
    echo "  FAIL  JavaScript regression tests (exit code $JS_TEST_EXIT)"
    fail=$((fail + 1))
  else
    echo "  PASS  JavaScript regression tests"
    pass=$((pass + 1))
  fi
else
  check "JavaScript regression tests" "0"
fi

echo "== React component/integration tests =="
if command -v npm >/dev/null 2>&1; then
  REACT_OUTPUT=$(cd "$ROOT/frontend" && npm test 2>&1 | python -c "
import sys, re
data = sys.stdin.read()
clean = re.sub(r'\x1b\[[0-9;]*m', '', data)
print(clean)
")
  REACT_TEST_EXIT=$?
  echo "$REACT_OUTPUT"
  # Parse the Vitest summary using Python — avoids grep/spacing issues.
  # Look for the "Tests N passed" pattern in the clean output.
  has_skip=$(echo "$REACT_OUTPUT" | grep -c 'skipped' || true)
  if [[ "$has_skip" -gt 0 ]]; then
    # Tests were skipped — gate must fail.
    echo "  FAIL  React component/integration tests (required tests were skipped)"
    fail=$((fail + 1))
  else
    # Extract the actual test count from the summary line "Tests N passed".
    ran_tests=$(echo "$REACT_OUTPUT" | python -c "
import sys, re
data = sys.stdin.read()
m = re.search(r'Tests +([0-9]+) +passed', data)
print(m.group(1) if m else '0')
")
    if [[ -z "$ran_tests" || "$ran_tests" -eq 0 ]]; then
      echo "  FAIL  React component/integration tests (zero tests executed)"
      fail=$((fail + 1))
    else
      echo "  PASS  React component/integration tests"
      pass=$((pass + 1))
    fi
  fi
else
  check "React component/integration tests" "0"
fi

echo "== python / javascript engine parity =="
bash "$ROOT/scripts/verify_parity.sh"
PARITY_EXIT=$?
if [[ $PARITY_EXIT -eq 0 ]]; then
  check "engines agree exactly (PASS)" "1"
elif [[ $PARITY_EXIT -eq 1 ]]; then
  check "engines disagree (FAIL)" "0"
else
  check "engines agreement skipped (recorded as FAIL — required check)" "0"
fi

echo "== static bundle =="
"$PY" - <<'PYBUNDLE'
import json, os, sys
from pathlib import Path

data = Path('../frontend/public/data')
problems = []

if not data.is_dir():
    print('  SKIP  static bundle not built')
    sys.exit(2)

required = ['meta.json', 'colleges.json', 'college-index.json', 'cutoffs.json', 'seats.json', 'branches.json']
for name in required:
    if not (data / name).exists():
        problems.append(f'missing {name}')

if not problems:
    full = json.loads((data / 'colleges.json').read_text())
    index = json.loads((data / 'college-index.json').read_text())
    seats = json.loads((data / 'seats.json').read_text())
    backend = json.loads(Path('app/data/colleges.json').read_text())

    recommendable = [c for c in backend['colleges'] if c['recommendable']]
    if len(full) != len(recommendable):
        problems.append(f'bundle has {len(full)} full records, backend has {len(recommendable)} recommendable')
    if len(index) != backend['meta']['college_count']:
        problems.append(f'name index has {len(index)} colleges, backend has {backend["meta"]["college_count"]}')

    for college in full:
        if college.get('placement') and not college['placement'].get('source_url'):
            problems.append(f"{college['college_code']}: bundled placement lost its source link")
        if college['data_confidence'] == 'S':
            if not (college.get('placement') or {}).get('provenance_caveat'):
                problems.append(f"{college['college_code']}: bundled grade S lost its caveat")

    if not any('1' in v for v in seats.values()):
        problems.append('no pre-round-1 seat figures were derived')

    total = sum(os.path.getsize(data / n) for n in required)
    if total > 2_000_000:
        problems.append(f'bundle is {total/1024/1024:.1f} MB, larger than expected for static hosting')

for p in problems[:10]:
    print(f'  FAIL  {p}')
if not problems:
    total = sum(os.path.getsize(data / n) for n in required)
    print(f'  PASS  static bundle complete and consistent ({total/1024:.0f} KB)')
    sys.exit(0)
sys.exit(1 if problems else 0)
PYBUNDLE
BUNDLE_EXIT=$?
assert_not_skipped "static bundle consistent with backend dataset" "$BUNDLE_EXIT"

echo "== advice-copy integrity (no corrupted Round 3 fragments) =="
"$PY" - <<'PYCOPY'
import sys
problems = []
for path in ('../backend/app/engine.py', '../frontend/src/engine/engine.js'):
    text = open(path, encoding='utf-8').read()
    # "then Note:" never appears in correct code (correct text is
    # "moves you to the next round without it. Note: ..."). It is the reliable
    # marker of the B4A-02 copy corruption, including when the sentence is split
    # across string-concatenation boundaries.
    if 'then Note:' in text:
        problems.append(f'{path}: corrupted fragment "then Note:" present (Round 3 consequence clause missing)')
    if 'procedure then Note' in text:
        problems.append(f'{path}: corrupted fragment "procedure then Note" present')
    if 'procedure Note' in text and 'moves you to the next round' not in text.split('procedure Note')[0][-200:]:
        problems.append(f'{path}: risk reasoning missing "moves you to the next round" before Round 3 note')
    if 'moves you to the next round' not in text:
        problems.append(f'{path}: missing "moves you to the next round" consequence clause')
    # Round 3 terminal-round warning must still be present
    if 'Round 3 is the last general counselling round' not in text:
        problems.append(f'{path}: missing Round 3 terminal-round warning')
    # No Round 4 promise
    if 'Round 4' in text and 'not supported' not in text:
        problems.append(f'{path}: mentions Round 4 without rejection context')

for p in problems:
    print(f'  FAIL  {p}')
if not problems:
    print('  PASS  advice copy is intact in both engines')
    sys.exit(0)
sys.exit(1)
PYCOPY
check "advice-copy integrity" "$([[ $? == 0 ]] && echo 1 || echo 0)"

echo "== frontend =="
if [[ -f "$ROOT/frontend/dist/index.html" ]]; then
  ROOTPAGE=$(curl -s --max-time 10 "$BASE/")
  check "built frontend served from the API origin" \
    "$(echo "$ROOTPAGE" | grep -c 'TNEA Counselling Advisor')"
else
  check "frontend built" "0"
fi

echo
echo "passed=$pass failed=$fail skipped=$skip"
[[ $fail -eq 0 ]] || exit 1
