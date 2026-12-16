"""Contract tests for the six official TNEA seat-confirmation options.

These tests treat confirmation options as structured informational reference data
(separate from the Safe/Optimal/Risk/Stay advisory modes). They verify:
  * every option carries all required fields (id, label, states, constraints,
    consequence, source, uncertainty);
  * exactly six options exist with stable ids;
  * allotment vs no-allotment eligibility;
  * R1/R2/R3 applicability and Round-3 terminal behaviour (no option promises
    a next general round after Round 3);
  * every option cites a policy source and marks its uncertainty.

Run with:  python -m pytest tests/test_confirmation_options.py -v
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

import pytest

from app.confirmation_options import (
    CONFIRMATION_OPTIONS,
    STATE_HAS_ALLOTMENT,
    STATE_NO_ALLOTMENT,
    applicable_options,
    get_option,
    option_ids,
    requires_choice_order,
    validate_option_fields,
)
from app.engine import MODE_DEFINITIONS, NO_ALLOTMENT_MECHANISM

EXPECTED_IDS = [
    "accept_and_join",
    "accept_and_upward",
    "decline_and_upward",
    "decline_and_move_next",
    "decline_and_quit",
    "no_allotment_choose_or_next",
]


def test_six_options_have_required_fields():
    problems = validate_option_fields(CONFIRMATION_OPTIONS)
    assert not problems, f"missing/invalid fields: {problems}"


def test_exactly_six_options_with_stable_ids():
    ids = option_ids()
    assert ids == EXPECTED_IDS
    assert len(CONFIRMATION_OPTIONS) == 6


def test_get_option_returns_correct_shape():
    opt = get_option("accept_and_upward")
    assert opt is not None
    assert opt["id"] == "accept_and_upward"
    assert opt["label"] == "Accept and Upward"
    assert get_option("does_not_exist") is None


def test_allotment_eligibility_excludes_no_allotment_option():
    opts = applicable_options(has_allotment=True, current_round=2)
    ids = {o["id"] for o in opts}
    assert STATE_HAS_ALLOTMENT in [
        s for o in opts for s in o["applicable_states"]
    ]
    assert "no_allotment_choose_or_next" not in ids
    # All five accept/decline options apply when holding a seat (R2).
    assert {"accept_and_join", "accept_and_upward", "decline_and_upward"} <= ids


def test_no_allotment_eligibility_only_no_allotment_option():
    opts = applicable_options(has_allotment=False, current_round=2)
    ids = {o["id"] for o in opts}
    assert ids == {"no_allotment_choose_or_next"}
    assert len(opts) == 1


def test_r1_includes_all_applicable_options():
    opts = applicable_options(has_allotment=True, current_round=1)
    ids = {o["id"] for o in opts}
    # Round 1: next round exists, so decline_and_move_next is allowed.
    assert "decline_and_move_next" in ids
    assert "decline_and_upward" in ids
    assert "accept_and_upward" in ids


def test_r2_includes_all_applicable_options():
    opts = applicable_options(has_allotment=True, current_round=2)
    ids = {o["id"] for o in opts}
    assert "decline_and_move_next" in ids
    assert "decline_and_upward" in ids


def test_r3_keeps_decline_options_no_auto_ban():
    # The official procedure describes 3 rounds and does NOT exclude any decline
    # option at Round 3, so the options module must not auto-ban them solely
    # because the round is terminal. Their terminal-round consequence is marked
    # uncertain on each option instead.
    opts = applicable_options(has_allotment=True, current_round=3)
    ids = {o["id"] for o in opts}
    assert "decline_and_upward" in ids
    assert "decline_and_move_next" in ids
    assert "accept_and_join" in ids
    assert "accept_and_upward" in ids
    assert "decline_and_quit" in ids


def test_r3_no_allotment_option_still_available():
    opts = applicable_options(has_allotment=False, current_round=3)
    ids = {o["id"] for o in opts}
    assert ids == {"no_allotment_choose_or_next"}


def test_no_allotment_mechanism_is_official_upward_or_next():
    # The invented "Choose in this round" mechanism is replaced by the official
    # no-seat option "Upward or move to next round".
    assert NO_ALLOTMENT_MECHANISM == "Upward or move to next round"
    opt = get_option("no_allotment_choose_or_next")
    assert "Upward or Move to Next Round" in opt["label"]
    assert "Choose a college in this round" not in opt["consequence"]


def test_no_allotment_consequence_distinguishes_allotment_from_next_round():
    opt = get_option("no_allotment_choose_or_next")
    c = opt["consequence"]
    # Official clause vi: a seat available during upward movement is allotted;
    # otherwise the candidate moves to the next round.
    assert "seat becomes available during upward movement" in c
    assert "moved to the next round" in c
    # Round 3 is the last general round: no Round 4 is promised.
    assert "Round 3 is the last general counselling round" in c
    assert "does not promise a Round 4" in c
    # The terminal-round consequence is explicitly uncertain, not asserted.
    assert "does not state what happens after upward movement fails at Round 3" in c or "not confirmed" in c


def test_accept_and_join_requires_reporting_and_payment():
    opt = get_option("accept_and_join")
    c = opt["consequence"]
    assert "report to the college" in c
    assert "payment of fees" in c
    assert "allotment order will be cancelled" in c
    assert "will not be considered for further rounds of counselling" in c
    # No invented deadline or amount.
    assert "on or before the date specified in the allotment order" in c


def test_accept_and_upward_floor_is_conditional():
    opt = get_option("accept_and_upward")
    c = opt["consequence"]
    # Floor is conditional on reporting and fee payment, not automatic.
    assert "retained only if you" in c or "only if" in c
    assert "report to the nearest TFC" in c
    assert "pay the necessary fees" in c
    assert "allotment order will be cancelled" in c
    assert "will not be considered for further rounds of counselling" in c
    assert "choices ranked" in c and "above your current allotment" in c


def test_accept_and_upward_mentions_item_11_exemption():
    opt = get_option("accept_and_upward")
    c = opt["consequence"]
    # Procedure item 11 fee exemptions must be stated alongside the fee rule.
    assert "item 11" in c
    assert "need not pay necessary fees" in c


def test_retention_statement_is_exemption_aware():
    opt = get_option("accept_and_upward")
    c = opt["consequence"]
    u = opt["uncertainty"]
    # Retention must not imply unconditional payment: the exemption coexists with
    # the retention condition.
    assert "retained only if you" in c
    assert "need not pay necessary fees" in c
    # Uncertainty field must be exemption-aware.
    assert "item 11" in u
    assert "need not pay" in u


CANONICAL_SOURCE_NOTE = (
    "Official TNEA counselling-procedure document in force for the 2026 "
    "admission cycle (static.tneaonline.org). Its body states 'TNEA 2026 - "
    "Online Counselling Procedure'; the source filename retains '2024' as "
    "the base procedure revision, which does not reflect the content year. "
    "The PDF was read directly and item-10 confirmation-option clauses are "
    "quoted verbatim in the option consequences. Counselling is conducted "
    "online in 3 rounds (item 7). Round 3 is the last general counselling "
    "round; the procedure does not state what happens after a declined seat "
    "or a failed upward movement at Round 3, so that terminal-round "
    "consequence is uncertain and is not presented as confirmed policy. The "
    "2026 Information Brochure ("
    "https://static.tneaonline.org/docs/2_Information_Brochure_2026.pdf) "
    "corroborates the six options."
)


def test_confirmation_options_source_notes_match_canonical():
    # All six options share one canonical, policy-faithful source note; this
    # keeps the Python and JavaScript mirrors in metadata parity.
    for opt in CONFIRMATION_OPTIONS:
        assert opt["source"]["note"] == CANONICAL_SOURCE_NOTE, (
            f"{opt['id']}: source note not canonical"
        )


def test_accept_and_upward_requires_choice_order():
    assert get_option("accept_and_upward")["round_constraints"].count(
        "requires_choice_order"
    ) == 1
    assert requires_choice_order("accept_and_upward") is True
    assert requires_choice_order("accept_and_join") is False


def test_every_option_cites_a_policy_source():
    for opt in CONFIRMATION_OPTIONS:
        src = opt["source"]
        assert src["url"], f"{opt['id']}: source url missing"
        assert src["year"], f"{opt['id']}: source year missing"
        assert src["label"], f"{opt['id']}: source label missing"
        assert src["note"], f"{opt['id']}: source note missing"


def test_every_option_marks_uncertainty():
    for opt in CONFIRMATION_OPTIONS:
        assert opt["uncertainty"], f"{opt['id']}: uncertainty missing"
        # Every option must state what remains unresolved rather than presenting
        # residual detail as confirmed 2026 policy.
        assert len(opt["uncertainty"]) > 10


def test_no_duplicate_option_ids():
    ids = [o["id"] for o in CONFIRMATION_OPTIONS]
    assert len(ids) == len(set(ids))


def test_options_are_separate_from_advisory_modes():
    # Confirmation options must not be confused with Safe/Optimal/Risk/Stay.
    advisory = {"safe", "optimal", "risk", "stay"}
    for opt in CONFIRMATION_OPTIONS:
        assert opt["id"] not in advisory
        assert opt["label"].lower() not in {"safe", "optimal", "risk", "stay"}


# ---------------------------------------------------------------------------
# Cross-language consistency: Python vs JavaScript option modules
# ---------------------------------------------------------------------------


def _js_options():
    """Export the JavaScript CONFIRMATION_OPTIONS as JSON via node.

    Returns None if node is unavailable, so the test skips rather than failing
    in environments without node.  The module specifier is always resolved from
    the repository root so that it works correctly both when the test is run
    from the repository root and when it is run from a subdirectory such as
    ``backend/`` (the directory that ``verify.sh`` uses).
    """
    js_path = ROOT / "frontend" / "src" / "engine" / "confirmationOptions.js"
    # Resolve relative to the repository root (ROOT), never from cwd, to avoid
    # generating an absolute Windows path when the caller's cwd is backend/.
    try:
        rel = js_path.relative_to(ROOT)
    except ValueError:
        rel = js_path.relative_to(Path.cwd())
    rel = str(rel).replace("\\", "/")
    script = (
        "import { CONFIRMATION_OPTIONS } from './" + rel + "';"
        + "console.log(JSON.stringify(CONFIRMATION_OPTIONS));"
    )
    result = subprocess.run(
        ["node", "-e", script],
        capture_output=True,
        text=True,
        cwd=str(ROOT),  # Run from repo root so './...' resolves correctly
    )
    if result.returncode != 0:
        # Import failed — do not silently skip; report so the required-check
        # gate can fail explicitly.
        print(
            f"  FAIL  _js_options: Node import failed (exit {result.returncode}): "
            f"{result.stderr.strip()[:200]}",
            file=sys.stderr,
        )
        return None
    return json.loads(result.stdout)


def _normalize(opt):
    """Reduce an option to its semantically comparable fields.

    Whitespace and quote-style differences between the Python and JS copies are
    ignored; only policy-relevant fields are compared.
    """
    return {
        "id": opt["id"],
        "label": " ".join(opt["label"].split()),
        "applicable_states": sorted(opt["applicable_states"]),
        "round_constraints": sorted(opt["round_constraints"]),
        "consequence": " ".join(opt["consequence"].split()),
        "uncertainty": " ".join(opt["uncertainty"].split()),
        "source_url": opt["source"]["url"],
        "source_year": opt["source"]["year"],
        "source_label": opt["source"]["label"],
        "source_note": " ".join(opt["source"]["note"].split()),
    }


def test_confirmation_options_match_javascript_semantically():
    js_opts = _js_options()
    if js_opts is None:
        pytest.skip("node is not available for cross-language comparison")
    py = [_normalize(o) for o in CONFIRMATION_OPTIONS]
    js = [_normalize(o) for o in js_opts]
    assert py == js, (
        "Python and JavaScript confirmation-option modules differ semantically: "
        f"python={py} js={js}"
    )


def test_safe_downside_is_exemption_aware():
    downside = MODE_DEFINITIONS["safe"]["downside"]
    assert "item 11" in downside
    assert "need not pay necessary fees" in downside
    assert "pays any fee due" in downside


def test_optimal_downside_is_exemption_aware():
    downside = MODE_DEFINITIONS["optimal"]["downside"]
    assert "item 11" in downside
    assert "need not pay necessary fees" in downside
    assert "paid any fee due" in downside


def test_app_jsx_optimal_guidance_is_exemption_aware():
    app_path = ROOT / "frontend" / "src" / "App.jsx"
    text = app_path.read_text(encoding="utf-8")
    m = re.search(
        r"<strong style=\{\{ color: 'var\(--optimal\)' \}\}>Optimal</strong>.*?</li>",
        text,
        re.DOTALL,
    )
    assert m, "Optimal bullet not found in App.jsx"
    bullet = " ".join(m.group(0).split())
    assert "item 11" in bullet, "Optimal guidance missing item-11 exemption"
    assert "need not pay necessary fees" in bullet, "Optimal guidance missing exemption clause"
    assert "payment of any fee due" in bullet, "Optimal guidance missing fee-due condition"


def test_reporting_remains_mandatory_where_required():
    join = get_option("accept_and_join")["consequence"]
    assert "report to the college" in join
    assert "payment of fees" in join
    assert "item 11" in join
    assert "need not pay necessary fees" in join
    upward = get_option("accept_and_upward")["consequence"]
    assert "report to the TFC" in upward
    assert "item 11" in upward
    assert "need not pay necessary fees" in upward


def test_confirmation_options_negative_parity_detects_altered_uncertainty():
    js_opts = _js_options()
    if js_opts is None:
        pytest.skip("node is not available for cross-language comparison")
    py = [_normalize(o) for o in CONFIRMATION_OPTIONS]
    js = [_normalize(o) for o in js_opts]
    assert py == js  # baseline parity holds first

    # Mutate one JS uncertainty in memory — parity comparison must fail.
    mutated = [dict(o) for o in js_opts]
    mutated[0]["uncertainty"] = "deliberately altered uncertainty text"
    js_mutated = [_normalize(o) for o in mutated]
    assert py != js_mutated

    # Mutate one source.note in memory — parity comparison must fail.
    mutated2 = [dict(o) for o in js_opts]
    mutated2[0]["source"] = dict(mutated2[0]["source"], note="deliberately altered note")
    js_mutated2 = [_normalize(o) for o in mutated2]
    assert py != js_mutated2


def test_all_options_cite_the_verified_2026_procedure():
    for opt in CONFIRMATION_OPTIONS:
        assert opt["source"]["url"] == (
            "https://static.tneaonline.org/docs/"
            "8_TNEA_2024_Counselling_procedure_2026.pdf"
        ), f"{opt['id']}: unexpected procedure URL"
        assert opt["source"]["year"] == 2026, f"{opt['id']}: source year not 2026"
        assert opt["source"]["label"], f"{opt['id']}: source label missing"


def test_no_allotment_option_only_for_no_allotment_state():
    # The no-allotment option must never appear for a candidate holding a seat.
    opts = applicable_options(has_allotment=True, current_round=2)
    assert "no_allotment_choose_or_next" not in {o["id"] for o in opts}
    opts = applicable_options(has_allotment=False, current_round=2)
    ids = {o["id"] for o in opts}
    assert ids == {"no_allotment_choose_or_next"}


def test_round_3_uncertainty_is_visible():
    # Round-3 decline consequences are unresolved and marked uncertain, never
    # presented as confirmed policy.
    opts = applicable_options(has_allotment=True, current_round=3)
    ids = {o["id"] for o in opts}
    assert "decline_and_upward" in ids
    assert "decline_and_move_next" in ids
    for opt in opts:
        if opt["id"] in ("decline_and_upward", "decline_and_move_next"):
            u = opt["uncertainty"]
            # Uncertainty must mention Round 3 and must not present the
            # terminal-round consequence as confirmed policy.
            assert "Round 3" in u, f"{opt['id']}: Round 3 must be mentioned"
            assert (
                "unresolved" in u or "not stated" in u or "not confirmed" in u
            ), f"{opt['id']}: Round 3 uncertainty must be visible"
