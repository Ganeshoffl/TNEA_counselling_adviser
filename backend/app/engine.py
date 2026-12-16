"""
Recommendation engine: Safe / Optimal / Risk, and the stay-versus-move-up call.

The three modes are not invented labels. They model what the confirmation options
that the Directorate of Technical Education actually offers (TNEA counselling
procedure, "Various confirmation options", item 10) imply for a stay-or-move
decision. The modes are advisory recommendations, not official TNEA actions.

A candidate holding an allotment has five official confirmation options; a sixth
("Upward or move to next round") applies only when no seat was allotted from the
choices.

  Accept and Upward   The candidate reports to the TFC and pays the necessary fee
                      ('as he/she has paid the necessary fee in the TFC'), then waits
                      for a higher choice. Under procedure item 11, candidates eligible
                      under the Government school 7.5% preferential treatment,
                      First Generation graduate scholarship scheme, and PMSS must
                      necessarily report but need not pay necessary fees. The
                      previously allotted choice is retained only if the candidate
                      reports and pays any fee due (unless exempt under item 11).
                      Non-reporting or non-payment cancels the allotment and the
                      candidate loses the seat and is not considered for further
                      rounds. Only choices ranked above the current allotment in the choice
                      order can be reached through upward movement.

  Decline and Upward  The candidate declines the allotted seat and waits for a
                      higher choice. If the upgrade does not arrive the candidate
                      "will be moved to the next round" WITHOUT the declined seat.
                      Counselling runs 3 rounds; there is no general next round
                      after Round 3, and the procedure does not state what happens
                      to a declined seat at Round 3, so that consequence is
                      uncertain. The downside here is real.

  Decline and move to next round / Decline and Quit
                      The seat is given up outright.

So:
  SAFE    -> high-probability upgrades pursued through Accept and Upward, where the
             existing seat is retained only if reporting is completed and any fee due
             is paid (unless exempt under item 11) (conditional floor).
  OPTIMAL -> best expected value, again through Accept and Upward.
  RISK    -> high-quality, low-probability targets that in practice require giving
             up the current seat, with the downside stated explicitly. At Round 3
             the engine does not advise declining, because there is no general next
             round to fall back to.

One more real constraint is surfaced rather than hidden: upward movement only
considers choices ranked ABOVE the current allotment in the candidate's own
choice list. A college this tool suggests can only be reached in upward movement
if the candidate had already placed it higher in their choice order; otherwise it
has to be pursued in a later round.

When a candidate has no current allotment, Accept and Upward / Decline and Upward
mechanisms do not apply — there is no seat to retain or decline. The engine
returns a distinct no-allotment verdict instead ("Upward or move to next round").
Round 3 is the last general counselling round; no Round 4 is promised.
"""

from __future__ import annotations

from typing import Any

from . import probability as prob
from .data_store import DataStore, ROUNDS_WITH_OFFICIAL_DATA, get_store
from .scoring import score_college, is_scorable

# Probability bands for the three heads.
SAFE_MIN = 0.80
OPTIMAL_MIN = 0.45
RISK_MIN = 0.12

# Minimum quality gain (points of the 0-100 score) before a move is worth advising.
SAFE_UPLIFT = 3.0
OPTIMAL_UPLIFT = 5.0
RISK_UPLIFT = 8.0

MODE_DEFINITIONS = {
    "safe": {
        "label": "Safe",
        "probability_band": f"{SAFE_MIN:.0%} and above",
        "objective": "Highest college quality among seats you are very likely to actually get.",
        "tnea_mechanism": "Accept and Upward",
        "downside": (
            "Conditional. Under Accept and Upward the previously allotted seat is "
            "retained only if the candidate reports to the TFC and pays the "
            "necessary fee; under procedure item 11, candidates eligible under "
            "the Government school 7.5% preferential treatment, First Generation "
            "graduate scholarship scheme, and PMSS must necessarily report to the "
            "colleges for admission but need not pay necessary fees; non-reporting "
            "or non-payment cancels the allotment and the candidate loses the seat "
            "and is not considered for further rounds."
        ),
    },
    "optimal": {
        "label": "Optimal",
        "probability_band": f"{OPTIMAL_MIN:.0%} to {SAFE_MIN:.0%}",
        "objective": "Best expected value, balancing how much better the college is against how likely you are to get it.",
        "tnea_mechanism": "Accept and Upward",
        "downside": (
            "Conditional. Still pursued through Accept and Upward, so a failed "
            "upgrade leaves you with your current seat only if you have reported "
            "and paid the necessary fee at the TFC; under procedure item 11, "
            "candidates eligible under the Government school 7.5% preferential "
            "treatment, First Generation graduate scholarship scheme, and PMSS must "
            "necessarily report to the colleges for admission but need not pay "
            "necessary fees; otherwise the allotment is cancelled and you lose "
            "the seat."
        ),
    },
    "risk": {
        "label": "Risk",
        "probability_band": f"{RISK_MIN:.0%} to {OPTIMAL_MIN:.0%}",
        "objective": "Highest quality colleges that are a genuine stretch for your rank. Large gain if it lands.",
        "tnea_mechanism": "Decline and Upward, or declining to a later round",
        "downside": (
            "Real. If you decline your seat and the upgrade does not arrive, the "
            "official procedure moves you to the next round without the declined "
            "seat, and you may end up with a weaker college or none."
        ),
    },
}

# Mechanism used when a candidate has no current allotment: Accept/Decline-Upward
# do not apply because there is no seat to retain or decline. The official
# no-seat option is "Upward or move to next round"; Round 3 is the last general
# round so no Round 4 is promised, and the terminal-round consequence is uncertain.
NO_ALLOTMENT_MECHANISM = "Upward or move to next round"

# Mechanism for a stay verdict: no upward/decline action is recommended
# when the engine advises staying with the current allotment (requirement H3).
STAY_MECHANISM = "Stay with current allotment"

UNSCORED_EXPLANATION = (
    "These colleges are reachable for your rank and their NIRF rank band is "
    "verified, but NIRF publishes no placement or laboratory figures for "
    "them (it publishes per-institute data only down to rank 200). They are "
    "listed so you can see them, without a quality score that would look "
    "comparable to a fully measured college."
)


def _candidate_rows(
    store: DataStore,
    student_rank: int,
    community: str,
    target_round: int,
    branch_filter: set[str] | None,
    choice_order: list[tuple[int, str]] | None = None,
    current_college_code: int | None = None,
    current_branch_code: str | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """
    Evaluate every recommendable college+branch the student could be allotted.

    If choice_order and current allotment are provided, rows are filtered to
    only those preferences strictly ABOVE the current allotment in the choice
    order. A choice below the current allotment is never described as reachable
    through upward movement.

    Returns two lists:
      scored    colleges with published placement data, which can be ranked on
                quality and therefore drive the Safe / Optimal / Risk heads;
      unscored  colleges whose NIRF rank band is verified but for which NIRF
                publishes no placement or laboratory figures.
    """
    scored: list[dict[str, Any]] = []
    unscored: list[dict[str, Any]] = []

    # Build the set of allowable upward targets from choice order.
    upward_targets: set[tuple[int, str]] | None = None
    if choice_order is not None and current_college_code is not None and current_branch_code is not None:
        # Normalise choice-order entries: accept both (college_code, branch_code)
        # tuples and {college_code, branch_code} objects (as JSON payloads arrive).
        normalised: list[tuple[int, str]] = []
        for pref in choice_order:
            if isinstance(pref, dict):
                normalised.append((int(pref["college_code"]), str(pref["branch_code"]).strip().upper()))
            else:
                normalised.append((int(pref[0]), str(pref[1]).strip().upper()))
        choice_order = normalised

        # Find the position of the current allotment in the choice order.
        current_key = (current_college_code, current_branch_code.strip().upper())
        current_position: int | None = None
        for i, pref in enumerate(choice_order):
            pref_key = (pref[0], pref[1].strip().upper())
            if pref_key == current_key:
                current_position = i
                break
        if current_position is not None:
            # Only choices strictly above the current allotment are upward targets.
            upward_targets = {
                (pref[0], pref[1].strip().upper())
                for pref in choice_order[:current_position]
            }
        else:
            # A provided choice order that does not contain the current allotment
            # (including an empty order) must never unlock unrestricted upward
            # candidates. Restrict to nothing so no upward move is advised.
            upward_targets = set()

    for college in store.recommendable_colleges():
        code = college["college_code"]
        quality = score_college(college, store)
        scorable = quality.get("scorable", False)

        for branch in college.get("branches", []):
            if branch_filter and branch not in branch_filter:
                continue
            # If upward targets are restricted, skip targets below current allotment.
            if upward_targets is not None:
                target_key = (code, branch.strip().upper())
                if target_key not in upward_targets:
                    continue
            estimate = prob.estimate(store, code, branch, community, student_rank, target_round)
            if estimate is None:
                continue
            row = {
                "college_code": code,
                "college_name": college["display_name"],
                "official_college_name": college["official_name"],
                "city": college.get("city"),
                "institution_type": college["institution_type"],
                "data_confidence": college["data_confidence"],
                "nirf": college.get("nirf"),
                "fee_band": college["fee_band"],
                "branch_code": branch,
                "branch_name": store.branch_name(branch),
                "quality": quality,
                "admission": estimate,
            }
            (scored if scorable else unscored).append(row)

    return scored, unscored


def _current_allotment_view(
    store: DataStore,
    college_code: int | None,
    branch_code: str | None,
) -> dict[str, Any] | None:
    if not college_code:
        return None
    college = store.college(college_code)
    if college is None:
        return {
            "known": False,
            "college_code": college_code,
            "message": f"College code {college_code} is not in the official TNEA 2026 general academic list.",
        }
    quality = score_college(college, store) if college.get("recommendable") else None
    return {
        "known": True,
        "college_code": college_code,
        "college_name": college["display_name"],
        "official_college_name": college["official_name"],
        "branch_code": branch_code,
        "branch_name": store.branch_name(branch_code) if branch_code else None,
        "institution_type": college["institution_type"],
        "data_confidence": college["data_confidence"],
        "quality": quality,
        "quality_unavailable_reason": (
            None
            if quality
            else (
                "This college has no NIRF presence, so no verified placement, "
                "laboratory or ranking data exists for it. Its quality cannot be "
                "scored, and this tool will not invent a number for it."
            )
        ),
    }


def _expected_value(mode: str, target_quality: float, probability: float, current_quality: float | None) -> dict[str, Any]:
    """
    Expected quality of attempting the move, using the correct fallback for the
    TNEA mechanism that the mode relies on.
    """
    if mode in ("safe", "optimal"):
        # Accept and Upward: a failed upgrade leaves the existing seat intact.
        fallback = current_quality
        if fallback is None:
            return {
                "expected_quality": None,
                "explanation": (
                    "Expected value needs the quality of your current seat, which "
                    "cannot be scored for that college."
                ),
            }
        ev = probability * target_quality + (1 - probability) * fallback
        return {
            "expected_quality": round(ev, 2),
            "fallback_quality": round(fallback, 2),
            "explanation": (
                "Under Accept and Upward, a failed upgrade keeps your current seat "
                "only if you report to the TFC and pay any fee due; under procedure "
                "item 11, eligible candidates report but need not pay necessary "
                "fees; otherwise the allotment is cancelled and you lose the seat."
            ),
        }
    # Risk: declining forfeits the seat, so the fallback is genuinely worse and is
    # not quantified as a score. We state that rather than invent a number.
    return {
        "expected_quality": None,
        "explanation": (
            "Not quantified. This path involves declining your seat, and the official "
            "procedure then moves you to the next round without it. "
            "Note: Round 3 is the last general counselling round; the procedure does not "
            "state what happens after a declined seat or a failed upward movement at "
            "Round 3, so that terminal-round consequence is uncertain and is not "
            "presented as confirmed policy. The outcome of that round depends on other "
            "candidates' choices and cannot be estimated honestly from published data."
        ),
    }


def _pick(mode: str, rows: list[dict[str, Any]], limit: int) -> list[dict[str, Any]]:
    if mode == "safe":
        pool = [r for r in rows if r["admission"]["probability"] >= SAFE_MIN]
        pool.sort(key=lambda r: (-r["quality"]["quality_score"], -r["admission"]["probability"]))
    elif mode == "optimal":
        pool = [r for r in rows if OPTIMAL_MIN <= r["admission"]["probability"] < SAFE_MIN]
        pool.sort(
            key=lambda r: -(r["quality"]["quality_score"] * r["admission"]["probability"])
        )
    else:
        pool = [r for r in rows if RISK_MIN <= r["admission"]["probability"] < OPTIMAL_MIN]
        pool.sort(key=lambda r: (-r["quality"]["quality_score"], -r["admission"]["probability"]))
    return pool[:limit]


def _verdict(
    mode: str,
    picks: list[dict[str, Any]],
    current: dict[str, Any] | None,
    choice_order: list[tuple[int, str]] | None = None,
    current_round: int | None = None,
) -> dict[str, Any]:
    uplift_needed = {"safe": SAFE_UPLIFT, "optimal": OPTIMAL_UPLIFT, "risk": RISK_UPLIFT}[mode]
    mechanism = MODE_DEFINITIONS[mode]["tnea_mechanism"]
    choice_order_provided = choice_order is not None
    is_terminal_round = current_round == 3

    # Terminal-round note appended when a decline/next-round consequence is
    # discussed. The official procedure describes 3 rounds and does not state the
    # consequence after Round 3, so we never promise a next general round at R3.
    terminal_note = (
        " Round 3 is the last general counselling round; the official procedure "
        "does not state a general next round after Round 3, and the consequence of "
        "a declined seat or a failed upward movement at Round 3 is not confirmed "
        "by the published procedure."
    ) if is_terminal_round else ""

    # --- No current allotment: distinct no-allotment advice path ---
    # Checked before "no picks" so a candidate without a seat always gets
    # no_allotment, even when no colleges pass the probability filter.
    if current is None and not picks:
        return {
            "action": "no_allotment",
            "headline": "No current allotment - upward or move to next round",
            "target": None,
            "target_quality": None,
            "probability": None,
            "expected_value": None,
            "tnea_mechanism": NO_ALLOTMENT_MECHANISM,
            "reasoning": (
                "You do not have a current allotment, so Accept and Upward / Decline "
                "and Upward mechanisms do not apply. Under the official 'Upward or "
                "move to next round' option you can opt for upward movement: if a "
                "seat becomes available during upward movement it will be allotted "
                "to you; if no seats are available during upward movement, you will "
                "be moved to the next round. Round 3 is the last general counselling "
                "round, so no Round 4 is promised and the consequence after upward "
                "movement fails at Round 3 is not stated by the official procedure."
                + terminal_note
            ),
        }

    if not picks:
        return {
            "action": "stay",
            "headline": "No option in this band",
            "reasoning": (
                "No college and branch combination falls in this probability band for "
                "your rank, community and round, so there is nothing to move up to here."
            ),
            "tnea_mechanism": STAY_MECHANISM,
            "downside": (
                "Stay: you keep your current allotment. No college in this "
                "probability band for your rank, community and round, so there is "
                "nothing to move up to here."
            ),
        }

    best = picks[0]
    target_quality = best["quality"]["quality_score"]
    probability = best["admission"]["probability"]

    current_quality = None
    if current and current.get("quality") and current["quality"].get("quality_score") is not None:
        current_quality = current["quality"]["quality_score"]

    ev = _expected_value(mode, target_quality, probability, current_quality)

    # No current allotment but there ARE picks → no_allotment with a target.
    if current is None:
        return {
            "action": "no_allotment",
            "headline": "No current allotment - upward or move to next round",
            "target": f"{best['college_name']} - {best['branch_name']}",
            "target_quality": target_quality,
            "probability": probability,
            "expected_value": ev,
            "tnea_mechanism": NO_ALLOTMENT_MECHANISM,
            "reasoning": (
                "You do not have a current allotment, so Accept and Upward / Decline "
                "and Upward mechanisms do not apply. Under the official 'Upward or "
                "move to next round' option you can opt for upward movement: if a "
                "seat becomes available during upward movement it will be allotted "
                "to you; if no seats are available during upward movement, you will "
                "be moved to the next round. Round 3 is the last general counselling "
                "round, so no Round 4 is promised and the consequence after upward "
                "movement fails at Round 3 is not stated by the official procedure."
                + terminal_note
                + " This is the strongest option in this band for your rank and "
                "community; choose a college based on your own preference list."
            ),
        }

    if current_quality is None:
        return {
            "action": "compare_not_possible",
            "headline": "Cannot compare against your current seat",
            "target": f"{best['college_name']} - {best['branch_name']}",
            "target_quality": target_quality,
            "probability": probability,
            "expected_value": ev,
            "tnea_mechanism": mechanism,
            "reasoning": (
                "Your current college has no verified NIRF, placement or laboratory "
                "data, so a like-for-like quality comparison is not possible. The "
                "option shown is the strongest in this band, but whether it is an "
                "upgrade for you cannot be established from official data."
            ),
        }

    uplift = target_quality - current_quality

    # Without choice order, upward reachability cannot be determined, so do not
    # recommend upward movement (requirement C3.6).
    if not choice_order_provided:
        return {
            "action": "stay",
            "headline": "Stay with your current allotment",
            "target": f"{best['college_name']} - {best['branch_name']}",
            "target_quality": target_quality,
            "current_quality": current_quality,
            "quality_uplift": round(uplift, 2),
            "probability": probability,
            "expected_value": ev,
            "tnea_mechanism": STAY_MECHANISM,
            "downside": (
                "Stay: you keep your current allotment. Upward reachability cannot "
                "be determined without your submitted choice order, so no specific "
                "college is offered as an upward-movement target."
            ),
            "reasoning": (
                f"The best option in this band scores {target_quality:.1f} against your "
                f"current {current_quality:.1f}. Upward reachability cannot be determined "
                f"without your submitted choice order, so no specific college is offered "
                f"as an upward-movement target. Provide your choice order to enable "
                f"upward-movement advice."
            ),
        }

    if uplift < uplift_needed:
        return {
            "action": "stay",
            "headline": "Stay with your current allotment",
            "target": f"{best['college_name']} - {best['branch_name']}",
            "target_quality": target_quality,
            "current_quality": current_quality,
            "quality_uplift": round(uplift, 2),
            "probability": probability,
            "expected_value": ev,
            "tnea_mechanism": STAY_MECHANISM,
            "downside": (
                "Stay: you keep your current allotment. The best upgrade in this "
                "band is below this mode's quality-gain threshold, so moving is not "
                "worth the effort or the fee."
            ),
            "reasoning": (
                f"The best option in this band scores {target_quality:.1f} against your "
                f"current {current_quality:.1f}, a gain of only {uplift:.1f} points. That "
                f"is below the {uplift_needed:.0f}-point threshold this mode uses, so "
                f"moving is not worth the effort or the fee."
            ),
        }

    if mode == "risk":
        # At the terminal round (R3) there is no general next round to fall back
        # to, and the procedure does not state the consequence of a declined seat
        # at Round 3. Do not advise declining a seat at R3.
        if is_terminal_round:
            return {
                "action": "stay",
                "headline": "Stay with your current allotment",
                "target": f"{best['college_name']} - {best['branch_name']}",
                "target_quality": target_quality,
                "current_quality": current_quality,
                "quality_uplift": round(uplift, 2),
                "probability": probability,
                "expected_value": ev,
                "tnea_mechanism": STAY_MECHANISM,
                "downside": (
                    "Stay: you keep your current allotment. We do not advise "
                    "declining your seat at Round 3 because Round 3 is the last "
                    "general counselling round and the official procedure does not "
                    "state what happens to a declined seat at Round 3."
                ),
                "reasoning": (
                    f"{best['college_name']} scores {target_quality:.1f} against your "
                    f"current {current_quality:.1f}, a gain of {uplift:.1f} points, "
                    f"but the estimated chance is only {probability:.0%}. Pursuing it "
                    f"would mean declining your current seat. At Round 3 there is no "
                    f"general next round to fall back to if the upgrade does not "
                    f"arrive, and the official procedure does not state the "
                    f"terminal-round consequence. We therefore do not advise "
                    f"declining at Round 3."
                ),
            }
        return {
            "action": "move_up_with_risk",
            "headline": "Worth a gamble, with a real downside",
            "target": f"{best['college_name']} - {best['branch_name']}",
            "target_quality": target_quality,
            "current_quality": current_quality,
            "quality_uplift": round(uplift, 2),
            "probability": probability,
            "expected_value": ev,
            "tnea_mechanism": mechanism,
            "reasoning": (
                f"{best['college_name']} scores {target_quality:.1f} against your current "
                f"{current_quality:.1f}, a gain of {uplift:.1f} points, but the estimated "
                f"chance is only {probability:.0%}. Pursuing it means declining your "
                f"current seat, and if the upgrade does not arrive the official procedure "
                f"moves you to the next round without it.{terminal_note}"
            ),
        }

    return {
        "action": "move_up",
        "headline": "Move up",
        "target": f"{best['college_name']} - {best['branch_name']}",
        "target_quality": target_quality,
        "current_quality": current_quality,
        "quality_uplift": round(uplift, 2),
        "probability": probability,
        "expected_value": ev,
        "tnea_mechanism": mechanism,
        "reasoning": (
            f"{best['college_name']} scores {target_quality:.1f} against your current "
            f"{current_quality:.1f}, a gain of {uplift:.1f} points, with an estimated "
            f"{probability:.0%} chance. Under Accept and Upward your existing "
            f"allotment is retained only if you report to the TFC and pay any fee "
            f"due; under procedure item 11, eligible candidates report but need not "
            f"pay necessary fees; non-reporting or non-payment cancels the allotment "
            f"and you lose the seat."
        ),
    }


def recommend(
    cutoff_mark: float,
    rank: int,
    community: str,
    current_round: int,
    current_college_code: int | None = None,
    current_branch_code: str | None = None,
    branches: list[str] | None = None,
    choice_order: list[tuple[int, str]] | None = None,
    limit: int = 10,
) -> dict[str, Any]:
    store = get_store()

    # Normalise choice-order entries: accept both (college_code, branch_code)
    # tuples and {college_code, branch_code} objects (as JSON payloads arrive).
    if choice_order is not None:
        normalised: list[tuple[int, str]] = []
        for pref in choice_order:
            if isinstance(pref, dict):
                normalised.append(
                    (int(pref["college_code"]), str(pref["branch_code"]).strip().upper())
                )
            else:
                normalised.append((int(pref[0]), str(pref[1]).strip().upper()))
        choice_order = normalised

    # Round validation: only officially published rounds are supported.
    # C1: Round 4 (and any other unpublished round) produces no recommendations.
    if current_round not in ROUNDS_WITH_OFFICIAL_DATA:
        empty_modes = {}
        for mode in ("safe", "optimal", "risk"):
            empty_modes[mode] = {
                "definition": MODE_DEFINITIONS[mode],
                "verdict": {
                    "action": "stay",
                    "headline": "No option in this band",
                    "reasoning": (
                        f"Round {current_round} is not a published TNEA 2026 general "
                        f"academic round. Published rounds: {ROUNDS_WITH_OFFICIAL_DATA}."
                    ),
                    "tnea_mechanism": MODE_DEFINITIONS[mode]["tnea_mechanism"],
                },
                "options": [],
                "option_count": 0,
            }
        return {
            "input": {
                "cutoff_mark": cutoff_mark,
                "rank": rank,
                "community": community,
                "current_round": current_round,
                "current_college_code": current_college_code,
                "current_branch_code": current_branch_code,
                "choice_order": (
                    [{"college_code": c, "branch_code": b} for c, b in choice_order]
                    if choice_order
                    else None
                ),
                "branch_filter": sorted(set(branches)) if branches else None,
            },
            "current_allotment": _current_allotment_view(
                store, current_college_code, current_branch_code
            ),
            "modes": empty_modes,
            "unscored_available_options": {
                "explanation": UNSCORED_EXPLANATION,
                "options": [],
                "option_count": 0,
            },
            "candidates_evaluated": 0,
            "scored_candidates": 0,
            "unscored_candidates": 0,
            "warnings": [
                f"TNEA has published rounds {ROUNDS_WITH_OFFICIAL_DATA} for the 2026 general "
                f"academic stream. Round {current_round} is not supported."
            ],
            "disclaimer": (
                "Probabilities are estimates derived from officially published TNEA 2026 "
                "closing ranks and round-wise vacancy figures. They are not guarantees. "
                "Actual allotment also depends on your own choice ordering and on how other "
                "candidates behave in the same round. Always confirm against tneaonline.org."
            ),
        }

    # Whether upward-target filtering is active (a choice order was provided together
    # with a current allotment). When active, an empty rows list means filtering removed
    # every candidate — official evidence may exist but nothing is reachable upward.
    upward_filtering_active = (
        choice_order is not None
        and current_college_code is not None
        and current_branch_code is not None
    )

    branch_filter = set(branches) if branches else None
    rows, unscored = _candidate_rows(
        store,
        rank,
        community,
        current_round,
        branch_filter,
        choice_order=choice_order,
        current_college_code=current_college_code,
        current_branch_code=current_branch_code,
    )
    current = _current_allotment_view(store, current_college_code, current_branch_code)

    # Choice-order validation (C5): a provided order that does not contain the
    # current allotment must never unlock unrestricted upward candidates. The
    # engine already restricts upward_targets to empty in _candidate_rows; here
    # we surface a clear warning so the candidate understands why no upward move
    # is advised.
    choice_order_warning = None
    if (
        choice_order is not None
        and current_college_code is not None
        and current_branch_code is not None
    ):
        current_key = (
            current_college_code,
            str(current_branch_code).strip().upper(),
        )
        if not any(
            (int(c), str(b).strip().upper()) == current_key for c, b in choice_order
        ):
            choice_order_warning = (
                "Your current allotment is not in your submitted choice order, so "
                "upward reachability cannot be judged and no upward candidates are "
                "unlocked. Include your current allotment in the choice order to "
                "receive upward-movement advice."
            )

    modes: dict[str, Any] = {}
    for mode in ("safe", "optimal", "risk"):
        picks = _pick(mode, rows, limit)
        modes[mode] = {
            "definition": MODE_DEFINITIONS[mode],
            "verdict": _verdict(
                mode, picks, current, choice_order=choice_order,
                current_round=current_round,
            ),
            "options": picks,
            "option_count": len(picks),
        }

    # Reachable options that cannot be quality-ranked, highest probability first.
    unscored.sort(key=lambda r: -r["admission"]["probability"])
    reachable_unscored = [r for r in unscored if r["admission"]["probability"] >= RISK_MIN][:limit]

    warnings: list[str] = []
    if current_round == 1:
        warnings.append(
            "Seats available before round 1 are reconstructed as (seats vacant after "
            "round 1 + seats allotted in round 1), because TNEA's only online "
            "pre-round seat matrix is from 2023."
        )
    if not rows:
        if upward_filtering_active:
            if choice_order is not None and len(choice_order) == 0:
                warnings.append(
                    "Your choice order is empty, so no upward targets can be reached. "
                    "Add colleges ranked above your current allotment to receive "
                    "upward-movement advice."
                )
            elif not any(
                (int(c), str(b).strip().upper())
                == (current_college_code, str(current_branch_code).strip().upper())
                for c, b in (choice_order or [])
            ):
                # Current allotment not in the order: covered by choice_order_warning below.
                pass
            else:
                warnings.append(
                    "Your current allotment is ranked first in your choice order, so "
                    "there are no choices above it to move up to. Rank other colleges "
                    "above it to receive upward-movement advice."
                )
        else:
            warnings.append(
                "No college and branch combination had official closing-rank evidence for "
                "this community and round, so no recommendation could be produced."
            )
    if choice_order_warning:
        warnings.append(choice_order_warning)

    return {
        "input": {
            "cutoff_mark": cutoff_mark,
            "rank": rank,
            "community": community,
            "current_round": current_round,
            "current_college_code": current_college_code,
            "current_branch_code": current_branch_code,
            "choice_order": (
                [{"college_code": c, "branch_code": b} for c, b in choice_order]
                if choice_order is not None
                else None
            ),
            "branch_filter": sorted(branch_filter) if branch_filter else None,
        },
        "current_allotment": current,
        "modes": modes,
        "unscored_available_options": {
            "explanation": UNSCORED_EXPLANATION,
            "options": reachable_unscored,
            "option_count": len(reachable_unscored),
        },
        "candidates_evaluated": len(rows) + len(unscored),
        "scored_candidates": len(rows),
        "unscored_candidates": len(unscored),
        "warnings": warnings,
        "cutoff_mark_note": (
            "cutoff_mark is accepted and echoed back for reference only. It is not "
            "used in the probability or scoring model: admission probability is driven "
            "by your TNEA rank relative to the officially published closing rank for the "
            "reference round, together with seat availability. Do not treat cutoff_mark "
            "as a cutoff for eligibility."
        ),
        "disclaimer": (
            "Probabilities are estimates derived from officially published TNEA 2026 "
            "closing ranks and round-wise vacancy figures. They are not guarantees. "
            "Actual allotment also depends on your own choice ordering and on how other "
            "candidates behave in the same round. Always confirm against tneaonline.org."
        ),
    }
