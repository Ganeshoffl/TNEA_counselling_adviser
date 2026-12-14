"""Engine behaviour tests for choice_order (position 1, 2, 3, absent, invalid).

These verify that upward movement only considers preferences ranked ABOVE the
current allotment, and that a missing choice order yields an insufficient-
information stay verdict rather than a claimed reachability.

Run with:  python -m pytest tests/test_choice_order_engine.py -v
"""

from __future__ import annotations

from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

import pytest

from app.engine import recommend

# MBC, round 2, rank 60000: college 5 (CS) and college 2 (CS) both carry
# official round-2 evidence for this community, so they are usable as fixtures.
BASE = dict(
    cutoff_mark=170.0,
    rank=60000,
    community="MBC",
    current_round=2,
    limit=10,
)


def _actions(r):
    return {m: r["modes"][m]["verdict"]["action"] for m in ("safe", "optimal", "risk")}


def _pick_codes(r):
    codes = set()
    for m in ("safe", "optimal", "risk"):
        for o in r["modes"][m]["options"]:
            codes.add((o["college_code"], o["branch_code"]))
    return codes


def test_current_at_position_1_nothing_above():
    # Current allotment is the first preference: nothing is ranked above it,
    # so no upward target can be reached.
    r = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[(2, "CS")],
    )
    assert _actions(r) == {"safe": "stay", "optimal": "stay", "risk": "stay"}
    assert _pick_codes(r) == set()


def test_current_at_position_2_one_above():
    # One preference (college 5 CS) is above the current allotment (college 2
    # CS): it is a candidate upward target.
    r = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[(5, "CS"), (2, "CS")],
    )
    codes = _pick_codes(r)
    assert (5, "CS") in codes, "choice above current allotment should be reachable"
    assert _pick_codes(r) == codes  # stable across modes


def test_current_at_position_3_two_above():
    # Two preferences (college 5 CS, college 1419 EC) are above the current
    # allotment (college 2 CS): both are candidate upward targets.
    r = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[(5, "CS"), (1419, "EC"), (2, "CS")],
    )
    codes = _pick_codes(r)
    assert (5, "CS") in codes, "first choice above current should be reachable"
    assert (1419, "EC") in codes, "second choice above current should be reachable"
    # The current allotment itself (position 3) is not an upward target.
    assert (2, "CS") not in codes


def test_no_choice_order_insufficient_information():
    # Without a choice order the engine must not claim upward reachability.
    r = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
    )
    for m in ("safe", "optimal", "risk"):
        v = r["modes"][m]["verdict"]
        assert v["action"] == "stay"
        assert "without your submitted choice order" in v["reasoning"], (
            f"{m}: should cite missing choice order, got: {v['reasoning']}"
        )


def test_invalid_college_code_in_choice_order_no_crash():
    # A preference that does not exist in the data simply yields no match for
    # that code; the engine must not crash.
    r = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[(999999, "CS"), (2, "CS")],
    )
    assert _actions(r) == {"safe": "stay", "optimal": "stay", "risk": "stay"}
    assert (999999, "CS") not in _pick_codes(r)


def test_invalid_branch_code_in_choice_order_no_crash():
    r = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[(2, "ZZZ"), (2, "CS")],
    )
    assert _actions(r) == {"safe": "stay", "optimal": "stay", "risk": "stay"}
    assert (2, "ZZZ") not in _pick_codes(r)


def test_choice_order_below_current_not_upward():
    # A preference ranked below the current allotment is never an upward target.
    r = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[(2, "CS"), (5, "CS")],
    )
    assert (5, "CS") not in _pick_codes(r), (
        "choice below current allotment must not be reachable upward"
    )


def test_no_allotment_with_choice_order_still_no_allotment():
    # A candidate without an allotment gets the no-allotment verdict even when
    # a choice order is supplied (Accept/Decline-Upward do not apply).
    params = dict(BASE)
    params["current_round"] = 1
    params["current_college_code"] = None
    params["current_branch_code"] = None
    params["choice_order"] = [(5, "CS"), (2, "CS")]
    r = recommend(**params)
    for m in ("safe", "optimal", "risk"):
        assert r["modes"][m]["verdict"]["action"] == "no_allotment"


def test_choice_order_empty_does_not_unlock_unrestricted():
    # A provided but empty choice order must never unlock unrestricted upward
    # candidates when a current allotment exists.
    r = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[],
    )
    assert _actions(r) == {"safe": "stay", "optimal": "stay", "risk": "stay"}
    assert _pick_codes(r) == set()
    assert any(
        "not in your submitted choice order" in w for w in r.get("warnings", [])
    ), f"expected missing-current warning, got: {r.get('warnings')}"


def test_choice_order_missing_current_does_not_unlock():
    # A provided order that does not contain the current allotment must never
    # unlock unrestricted upward candidates.
    r = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[(5, "CS"), (1419, "EC")],
    )
    assert _actions(r) == {"safe": "stay", "optimal": "stay", "risk": "stay"}
    assert _pick_codes(r) == set()
    assert any(
        "not in your submitted choice order" in w for w in r.get("warnings", [])
    )


def test_choice_order_valid_current_at_position_3():
    # A valid order containing the current allotment at position 3 processes
    # normally and exposes only choices above it as upward targets, with no
    # missing-current warning.
    r = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[(5, "CS"), (1419, "EC"), (2, "CS")],
    )
    assert not any(
        "not in your submitted choice order" in w for w in r.get("warnings", [])
    ), f"unexpected missing-current warning: {r.get('warnings')}"
    codes = _pick_codes(r)
    assert (5, "CS") in codes
    assert (1419, "EC") in codes
    assert (2, "CS") not in codes


# ---------------------------------------------------------------------------
# F3: warning truthfulness — distinguish missing evidence from choice-order
# filtering that removes every candidate.
# ---------------------------------------------------------------------------


def test_empty_choice_order_warns_empty_not_missing_evidence():
    # A provided but empty choice order with a current allotment: filtering is
    # active, so the warning must say the choice order is empty, not that there
    # is no closing-rank evidence (evidence exists for MBC/R2).
    r = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[],
    )
    assert _actions(r) == {"safe": "stay", "optimal": "stay", "risk": "stay"}
    assert _pick_codes(r) == set()
    warnings = r.get("warnings", [])
    assert any("choice order is empty" in w for w in warnings), (
        f"expected empty-choice-order warning, got: {warnings}"
    )
    assert not any(
        "no college and branch combination had official closing-rank evidence" in w
        for w in warnings
    ), f"should not claim missing evidence when filtering removed rows: {warnings}"


def test_current_at_top_warns_nothing_above():
    # Current allotment at position 1: nothing is ranked above it. The warning
    # must explain that nothing is above the current allotment, not missing
    # evidence.
    r = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[(2, "CS")],
    )
    assert _actions(r) == {"safe": "stay", "optimal": "stay", "risk": "stay"}
    assert _pick_codes(r) == set()
    warnings = r.get("warnings", [])
    assert any("ranked first" in w for w in warnings), (
        f"expected current-at-top warning, got: {warnings}"
    )
    assert not any(
        "no college and branch combination had official closing-rank evidence" in w
        for w in warnings
    )


def test_missing_current_still_warns_not_in_order():
    # A provided order that does not contain the current allotment keeps the
    # specific missing-current warning.
    r = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[(5, "CS"), (1419, "EC")],
    )
    assert _actions(r) == {"safe": "stay", "optimal": "stay", "risk": "stay"}
    assert _pick_codes(r) == set()
    warnings = r.get("warnings", [])
    assert any(
        "not in your submitted choice order" in w for w in warnings
    ), f"expected missing-current warning, got: {warnings}"


def test_no_choice_order_with_evidence_no_empty_warning():
    # Without a choice order (None) and with evidence present, there must be no
    # choice-order-related warning; the engine falls back to stay with
    # insufficient-information reasoning instead of filtering.
    r = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
    )
    warnings = r.get("warnings", [])
    assert not any(
        "choice order" in w.lower() for w in warnings
    ), f"unexpected choice-order warning with no order submitted: {warnings}"
    for m in ("safe", "optimal", "risk"):
        v = r["modes"][m]["verdict"]
        assert v["action"] == "stay"
        assert "without your submitted choice order" in v["reasoning"], (
            f"{m}: should cite missing choice order, got: {v['reasoning']}"
        )


# ---------------------------------------------------------------------------
# F5: empty-order parity — Python echo must preserve [] distinct from None.
# ---------------------------------------------------------------------------


def test_empty_choice_order_echo_preserves_empty_list():
    # choice_order=[] must echo back as [] (not None); None must echo as None.
    r_empty = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[],
    )
    assert r_empty["input"]["choice_order"] == [], (
        f"expected [] echo, got: {r_empty['input']['choice_order']}"
    )

    r_none = recommend(
        **BASE,
        current_college_code=2,
        current_branch_code="CS",
    )
    assert r_none["input"]["choice_order"] is None, (
        f"expected None echo, got: {r_none['input']['choice_order']}"
    )


def test_empty_choice_order_echo_without_current_allotment():
    # Empty choice order without a current allotment: no filtering, echo is [].
    params = dict(BASE)
    params["current_college_code"] = None
    params["current_branch_code"] = None
    params["choice_order"] = []
    r = recommend(**params)
    assert r["input"]["choice_order"] == []
    for m in ("safe", "optimal", "risk"):
        assert r["modes"][m]["verdict"]["action"] == "no_allotment"
