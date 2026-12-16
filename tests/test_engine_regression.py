"""Permanent regression tests for TNEA counselling engine (C1-C6, H3, H4 + data invariants).

Run with:  python -m pytest tests/  (or  python -m pytest tests/test_engine_regression.py -v)
These tests are also invoked by scripts/verify.sh.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app.data_store import get_store, ROUNDS_WITH_OFFICIAL_DATA, SUPPORTED_ROUNDS  # noqa: E402
from app.engine import recommend  # noqa: E402
from app.main import app  # noqa: E402
from app.models import RecommendRequest  # noqa: E402

from fastapi.testclient import TestClient  # noqa: E402


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _rec(**kw):
    """Build a recommend call with sensible defaults."""
    defaults = {
        "cutoff_mark": 170.0,
        "rank": 60000,
        "community": "MBC",
        "current_round": 2,
        "current_college_code": None,
        "current_branch_code": None,
        "choice_order": None,
        "branches": None,
        "limit": 10,
    }
    defaults.update(kw)
    return recommend(**defaults)


def _mode_block(r, mode):
    return r["modes"][mode]["verdict"]


# ---------------------------------------------------------------------------
# C1: Round 4 is rejected everywhere
# ---------------------------------------------------------------------------

def test_c1_model_rejects_round_4():
    with pytest.raises(Exception):
        RecommendRequest(
            cutoff_mark=180.0, rank=30000, community="MBC", current_round=4
        )


def test_c1_engine_zero_options_round_4():
    r = _rec(current_round=4, current_college_code=2718, current_branch_code="CS")
    total = sum(m["option_count"] for m in r["modes"].values())
    assert total == 0


def test_c1_engine_warns_round_4():
    r = _rec(current_round=4, current_college_code=2718, current_branch_code="CS")
    assert r["warnings"], "Round 4 engine profile must carry a warning"
    assert any("Round 4" in w or "not supported" in w for w in r["warnings"])


def test_c1_supported_rounds_are_1_2_3():
    assert SUPPORTED_ROUNDS == [1, 2, 3]
    assert ROUNDS_WITH_OFFICIAL_DATA == [1, 2, 3]


# ---------------------------------------------------------------------------
# C2: Round 3 must never promise an unconditional next general round
# ---------------------------------------------------------------------------

# C2: Round 3 must never promise an unconditional next general round
# ---------------------------------------------------------------------------

# Reproduced audit profile: rank=150000, community=SC, current=5/CS, round=3,
# with a choice order that places a reachable upward target above the current
# allotment. Before the fix this returned move_up_with_risk and advised
# declining the seat with a "moved to the next round" promise at R3.
_R3_RISK_PROFILE = dict(
    cutoff_mark=150.0,
    rank=150000,
    community="SC",
    current_round=3,
    current_college_code=5,
    current_branch_code="CS",
    choice_order=[(2006, "CS"), (2718, "CS"), (5, "CS")],
)


def test_c2_r3_risk_does_not_advise_decline_or_promise_next_round():
    r = _rec(**_R3_RISK_PROFILE)
    v = _mode_block(r, "risk")
    # At the terminal round there is no general next round to fall back to, so
    # the engine must not advise declining the seat.
    assert v["action"] == "stay", f"R3 risk must stay at R3, got: {v['action']}"
    reasoning = v["reasoning"].lower()
    # The engine must not promise a next general round at R3.
    assert "moves you to the next round" not in reasoning, (
        "R3 risk must not promise a next general round; got: "
        f"{v['reasoning']}"
    )
    assert "will be moved to the next round" not in reasoning
    assert "round 4" not in reasoning, "R3 risk must not promise Round 4"
    assert "do not advise declining at round 3" in reasoning, (
        f"R3 risk should explain why decline is not advised, got: {v['reasoning']}"
    )


def test_c2_r2_risk_still_advises_decline():
    # Decline must NOT be banned at R1/R2: the official procedure moves a
    # declined seat to the next round there. Only R3 is terminal.
    r = _rec(
        cutoff_mark=150.0,
        rank=150000,
        community="SC",
        current_round=2,
        current_college_code=5,
        current_branch_code="CS",
        choice_order=[(2006, "CS"), (2718, "CS"), (5, "CS")],
    )
    assert _mode_block(r, "risk")["action"] == "move_up_with_risk"


# ---------------------------------------------------------------------------
# C3: Upward reachability requires verified choice-order reachability
# ---------------------------------------------------------------------------

def test_c3_without_choice_order_no_upward_claim():
    r = _rec(
        current_round=2,
        current_college_code=2718,
        current_branch_code="CS",
    )
    for mode in ("safe", "optimal", "risk"):
        v = _mode_block(r, mode)
        mech = v.get("tnea_mechanism", "")
        if "Accept and Upward" in mech:
            assert "choice order" in v["reasoning"].lower(), (
                f"C3: {mode} claims upward reachability without choice order reference"
            )


def test_c3_higher_preference_reachable():
    r = _rec(
        current_round=2,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[(5, "CS"), (2, "CS")],
    )
    for mode in ("safe", "optimal", "risk"):
        pick_codes = [
            (o["college_code"], o["branch_code"]) for o in r["modes"][mode]["options"]
        ]
        if pick_codes:
            assert (5, "CS") in pick_codes, (
                f"C3: {mode} higher preference (5, CS) not reachable despite being above current in choice order"
            )


def test_c3_lower_preference_not_reachable():
    r = _rec(
        current_round=2,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[(2, "CS"), (5, "CS")],
    )
    for mode in ("safe", "optimal", "risk"):
        pick_codes = [
            (o["college_code"], o["branch_code"]) for o in r["modes"][mode]["options"]
        ]
        assert (5, "CS") not in pick_codes, (
            f"C3: {mode} lower preference (5, CS) incorrectly reachable"
        )


def test_c3_choice_order_api_field_accepted():
    # The API model must accept choice_order without error.
    req = RecommendRequest(
        cutoff_mark=170.0,
        rank=60000,
        community="MBC",
        current_round=2,
        current_college_code=2,
        current_branch_code="CS",
        choice_order=[
            {"college_code": 5, "branch_code": "CS"},
            {"college_code": 2, "branch_code": "CS"},
        ],
    )
    assert req.choice_order is not None
    assert len(req.choice_order) == 2


# ---------------------------------------------------------------------------
# C4: Confirmation-option contract distinguishes counselling states
# ---------------------------------------------------------------------------

def test_c4_no_allotment_action():
    r = _rec(current_round=1)
    for mode in ("safe", "optimal", "risk"):
        v = _mode_block(r, mode)
        assert v["action"] == "no_allotment", (
            f"C4: {mode} action should be 'no_allotment' when no seat, got '{v['action']}'"
        )
        mech = v.get("tnea_mechanism", "")
        assert "Accept and Upward" not in mech
        assert "Decline and Upward" not in mech


def test_c4_no_automatic_supplementary_enrollment():
    r = _rec(
        cutoff_mark=180.0,
        rank=50000,
        community="OC",
        current_round=3,
        current_college_code=2718,
        current_branch_code="CS",
    )
    reasoning = _mode_block(r, "risk")["reasoning"].lower()
    assert not ("supplementary" in reasoning and "eligible" in reasoning), (
        "C4: Risk verdict implies automatic supplementary counselling eligibility"
    )


def test_c4_allotment_mechanism_is_valid():
    r = _rec(
        current_round=2,
        current_college_code=2718,
        current_branch_code="CS",
    )
    valid = {
        "Accept and Upward",
        "Decline and Upward, or declining to a later round",
        "Choose in this round",
        "Stay with current allotment",
    }
    for mode in ("safe", "optimal", "risk"):
        mech = _mode_block(r, mode).get("tnea_mechanism", "")
        assert mech in valid, f"C4: {mode} has unexpected mechanism: {mech}"


# ---------------------------------------------------------------------------
# C5: No-allotment candidates never get Accept/Decline-upward mechanisms
# ---------------------------------------------------------------------------

def test_c5_no_allotment_no_upward_mechanisms():
    r = _rec(current_round=1)
    assert r["current_allotment"] is None
    for mode in ("safe", "optimal", "risk"):
        v = _mode_block(r, mode)
        mech = v.get("tnea_mechanism", "")
        assert "Accept and Upward" not in mech
        assert "Decline and Upward" not in mech
        assert "Decline and move to next round" not in mech

    r3 = _rec(current_round=3)
    assert r3["current_allotment"] is None
    for mode in ("safe", "optimal", "risk"):
        v = _mode_block(r3, mode)
        mech = v.get("tnea_mechanism", "")
        assert "Accept and Upward" not in mech
        assert "Decline and Upward" not in mech


# ---------------------------------------------------------------------------
# C6: No future-round evidence leakage
# ---------------------------------------------------------------------------

def test_c6_r1_no_future_evidence():
    store = get_store()
    keys_no_r1 = [
        k for k, v in store.cutoffs.items() if 2 in v and 3 in v and 1 not in v
    ]
    assert keys_no_r1, "Need at least one key with R2/R3 but no R1 cutoff"
    key = keys_no_r1[0]
    _rec_val, used_round = store.reference_cutoff(key[0], key[1], key[2], 1)
    assert used_round is None, (
        f"C6: reference_cutoff(target=1) used round {used_round} future evidence when R1 absent"
    )


def test_c6_r2_no_future_evidence():
    store = get_store()
    keys_no_r2 = [
        k for k, v in store.cutoffs.items() if 3 in v and 1 not in v and 2 not in v
    ]
    assert keys_no_r2, "Need at least one key with R3 but no R1/R2 cutoff"
    key = keys_no_r2[0]
    _rec_val, used_round = store.reference_cutoff(key[0], key[1], key[2], 2)
    assert used_round is None, (
        f"C6: reference_cutoff(target=2) used round {used_round} future evidence when R2 absent"
    )


def test_c6_r1_options_use_only_r1_or_earlier_evidence():
    r = _rec(current_round=1)
    store = get_store()
    for mode in ("safe", "optimal", "risk"):
        for o in r["modes"][mode]["options"]:
            er = o["admission"]["evidence_round"]
            if er is not None:
                assert er <= 1, (
                    f"C6: R1 option {o['college_code']}-{o['branch_code']} uses round {er} evidence"
                )


# ---------------------------------------------------------------------------
# H3: Stay verdict does not recommend upward/decline
# ---------------------------------------------------------------------------

def test_h3_stay_verdict_neutral_mechanism():
    r = _rec(
        cutoff_mark=180.0,
        rank=50000,
        community="OC",
        current_round=3,
        current_college_code=2718,
        current_branch_code="CS",
    )
    for mode in ("safe", "optimal", "risk"):
        v = _mode_block(r, mode)
        if v["action"] == "stay":
            mech = v.get("tnea_mechanism", "")
            assert mech == "Stay with current allotment", (
                f"H3: {mode} action=stay has mechanism '{mech}'"
            )


# ---------------------------------------------------------------------------
# H4: Unknown college code produces unknown-code verdict
# ---------------------------------------------------------------------------

def test_h4_unknown_college_code():
    r = _rec(
        cutoff_mark=180.0,
        rank=20000,
        community="OC",
        current_round=2,
        current_college_code=9999,
        current_branch_code="CS",
    )
    cur = r["current_allotment"]
    assert cur is not None and cur.get("known") is False
    msg = cur.get("message", "")
    assert "not in the official TNEA 2026 general academic list" in msg, (
        f"H4: unexpected message: {msg}"
    )
    assert "no verified NIRF" not in msg
    assert "no NIRF data" not in msg.lower()


# ---------------------------------------------------------------------------
# H4b: Unknown college codes in choice_order -> HTTP 422
# ---------------------------------------------------------------------------

def _api_recommend(**kw):
    """POST /api/recommend via TestClient with sensible defaults."""
    defaults = {
        "cutoff_mark": 170.0,
        "rank": 60000,
        "community": "MBC",
        "current_round": 2,
        "current_college_code": None,
        "current_branch_code": None,
        "choice_order": None,
        "branches": None,
        "limit": 10,
    }
    defaults.update(kw)
    return _CLIENT.post("/api/recommend", json=defaults)


def test_h4b_api_rejects_unknown_current_college_code():
    r = _api_recommend(current_college_code=9999, current_branch_code="CS")
    assert r.status_code == 422, r.text
    body = r.json()
    assert "9999" in body["detail"]
    assert "official TNEA 2026 general academic list" in body["detail"]


def test_h4c_api_rejects_unknown_choice_order_college_code():
    r = _api_recommend(choice_order=[{"college_code": 9999, "branch_code": "CS"}])
    assert r.status_code == 422, r.text
    body = r.json()
    assert "9999" in body["detail"]
    assert "choice order" in body["detail"]
    assert "official TNEA 2026 general academic list" in body["detail"]


def test_h4d_api_rejects_mixed_valid_and_unknown_choice_order():
    r = _api_recommend(
        choice_order=[
            {"college_code": 2006, "branch_code": "CS"},
            {"college_code": 9999, "branch_code": "CS"},
        ]
    )
    assert r.status_code == 422, r.text
    body = r.json()
    assert "9999" in body["detail"]
    assert "choice order" in body["detail"]


def test_h4e_api_accepts_valid_official_college_codes():
    r = _api_recommend(
        current_college_code=2006,
        current_branch_code="CS",
        choice_order=[{"college_code": 2006, "branch_code": "CS"}],
    )
    assert r.status_code == 200, r.text


def test_h4f_api_accepts_valid_but_unscorable_college_1013():
    r = _api_recommend(choice_order=[{"college_code": 1013, "branch_code": "CS"}])
    assert r.status_code == 200, r.text


def test_h4g_api_preserves_missing_choice_order():
    # choice_order key absent entirely from request body.
    defaults = {
        "cutoff_mark": 170.0,
        "rank": 60000,
        "community": "MBC",
        "current_round": 2,
        "current_college_code": None,
        "current_branch_code": None,
        "branches": None,
        "limit": 10,
    }
    r = _CLIENT.post("/api/recommend", json=defaults)
    assert r.status_code == 200, r.text


def test_h4h_api_preserves_null_choice_order():
    r = _api_recommend(choice_order=None)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["input"]["choice_order"] is None


def test_h4i_api_preserves_empty_choice_order():
    r = _api_recommend(choice_order=[])
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["input"]["choice_order"] == []


def test_h4j_api_preserves_no_allotment_request():
    r = _api_recommend(
        current_college_code=None,
        current_branch_code=None,
        choice_order=[],
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["current_allotment"] is None


# ---------------------------------------------------------------------------
# Data invariants
# ---------------------------------------------------------------------------

def test_data_grades_consistent():
    store = get_store()
    counts = {"A": 0, "S": 0, "B": 0, "U": 0}
    for c in store.colleges.values():
        grade = c["data_confidence"]
        counts[grade] = counts.get(grade, 0) + 1
        placement = c.get("placement")
        infra = c.get("infrastructure")

        if grade == "A":
            assert placement and placement.get("hosted_by") == "ministry"
        elif grade == "S":
            assert placement is not None
            assert placement.get("hosted_by") == "institution"
            assert placement.get("provenance_caveat")
            assert placement.get("source_url")
            assert placement.get("disclosure_year") in (2025, 2026)
            if infra:
                assert infra.get("provenance_caveat")
        elif grade in ("B", "U"):
            assert not placement

        if grade in ("A", "S", "B"):
            assert c["recommendable"], f"{c['college_code']}: grade {grade} should be recommendable"
        if grade == "U":
            assert not c["recommendable"], f"{c['college_code']}: grade U must not be recommendable"

    assert counts.get("S", 0) > 0, "no grade S colleges were produced"


# ---------------------------------------------------------------------------
# API: confirmation-options endpoint (read-only, stateless)
# ---------------------------------------------------------------------------

_CLIENT = TestClient(app)


def _get_confirmation_options(**params):
    return _CLIENT.get("/api/confirmation-options", params=params)


def test_confirmation_options_endpoint_schema():
    r = _get_confirmation_options(has_allotment="false")
    assert r.status_code == 200, r.text
    body = r.json()
    assert set(body) >= {
        "candidate_state",
        "current_round",
        "options",
        "option_count",
        "note",
    }
    assert body["candidate_state"] == "no_allotment"
    assert body["option_count"] == len(body["options"])
    for opt in body["options"]:
        assert set(opt) >= {
            "id",
            "label",
            "applicable_states",
            "round_constraints",
            "consequence",
            "source",
            "uncertainty",
        }
        assert opt["source"]["url"] == (
            "https://static.tneaonline.org/docs/"
            "8_TNEA_2024_Counselling_procedure_2026.pdf"
        )
        assert opt["source"]["year"] == 2026


def test_confirmation_options_endpoint_filters_by_state():
    r_allottee = _get_confirmation_options(has_allotment="true", current_round="2")
    assert r_allottee.status_code == 200
    ids_allottee = {o["id"] for o in r_allottee.json()["options"]}
    assert "no_allotment_choose_or_next" not in ids_allottee
    assert {
        "accept_and_join",
        "accept_and_upward",
        "decline_and_upward",
        "decline_and_move_next",
        "decline_and_quit",
    } <= ids_allottee

    r_none = _get_confirmation_options(has_allotment="false", current_round="2")
    assert r_none.status_code == 200
    ids_none = {o["id"] for o in r_none.json()["options"]}
    assert ids_none == {"no_allotment_choose_or_next"}


def test_confirmation_options_endpoint_round_3_keeps_decline_options():
    # The endpoint must not auto-ban decline options at Round 3.
    r = _get_confirmation_options(has_allotment="true", current_round="3")
    assert r.status_code == 200
    ids = {o["id"] for o in r.json()["options"]}
    assert "decline_and_upward" in ids
    assert "decline_and_move_next" in ids


def test_confirmation_options_endpoint_rejects_unsupported_round():
    r = _get_confirmation_options(has_allotment="true", current_round="99")
    assert r.status_code == 422


def test_source_urls_are_well_formed():
    # Every source_url in the bundled college data must be a parseable,
    # well-formed URL. This is a format check only — it does not make network
    # calls, so transient external failures cannot block CI.
    from urllib.parse import urlparse

    colleges = json.loads(
        (ROOT / "backend" / "app" / "data" / "colleges.json").read_text(
            encoding="utf-8"
        )
    )["colleges"]
    problems = []
    for college in colleges:
        for key in ("nirf", "placement", "infrastructure"):
            v = college.get(key) or {}
            u = v.get("source_url", "")
            if not u:
                continue
            parsed = urlparse(u)
            if not parsed.scheme or not parsed.netloc:
                problems.append(
                    f"college {college['college_code']} {key}: not a valid URL: {u}"
                )
            if " " in u:
                problems.append(
                    f"college {college['college_code']} {key}: URL contains unencoded space: {u}"
                )
    assert not problems, "\n".join(problems)
