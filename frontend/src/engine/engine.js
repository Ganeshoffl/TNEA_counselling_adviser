/**
 * Recommendation engine. Port of backend/app/engine.py.
 *
 * The three modes are this tool’s advisory labels (Safe / Optimal / Risk),
 * not official TNEA confirmation options. The official confirmation options
 * are published in the TNEA counselling procedure and carried separately by
 * the confirmation-options module.
 *
 * Safe and Optimal rely on Accept and Upward: retention of the previously
 * allotted choice is conditional on reporting and payment of any fee due; under
 * procedure item 11, eligible candidates report but need not pay necessary fees;
 * non-reporting or non-payment cancels the allotment and the candidate loses
 * the seat. Risk relies on declining, and
 * a failed upgrade moves the candidate to the next round without the seat.
 *
 * When a candidate has no current allotment, Accept and Upward / Decline and Upward
 * mechanisms do not apply — there is no seat to retain or decline. The engine
 * returns a distinct no-allotment verdict instead.
 */

import { estimate } from './probability.js'
import { scoreCollege } from './scoring.js'
import { ROUNDS_WITH_OFFICIAL_DATA } from './dataStore.js'
import { pyFixed, pyPercent0, pyRound } from './pyCompat.js'

const SAFE_MIN = 0.8
const OPTIMAL_MIN = 0.45
const RISK_MIN = 0.12

const SAFE_UPLIFT = 3.0
const OPTIMAL_UPLIFT = 5.0
const RISK_UPLIFT = 8.0

const UPLIFT_NEEDED = { safe: SAFE_UPLIFT, optimal: OPTIMAL_UPLIFT, risk: RISK_UPLIFT }

export const MODE_DEFINITIONS = {
  safe: {
    label: 'Safe',
    probability_band: '80% and above',
    objective:
      'Highest college quality among seats you are very likely to actually get.',
    tnea_mechanism: 'Accept and Upward',
    downside:
      'Conditional. Under Accept and Upward the previously allotted seat is ' +
      'retained only if the candidate reports to the TFC and pays the necessary ' +
      'fee; under procedure item 11, candidates eligible under ' +
      'the Government school 7.5% preferential treatment, First Generation ' +
      'graduate scholarship scheme, and PMSS must necessarily report to the ' +
      'colleges for admission but need not pay necessary fees; non-reporting ' +
      'or non-payment cancels the allotment and the candidate loses the seat ' +
      'and is not considered for further rounds.',
  },
  optimal: {
    label: 'Optimal',
    probability_band: '45% to 80%',
    objective:
      'Best expected value, balancing how much better the college is against how ' +
      'likely you are to get it.',
    tnea_mechanism: 'Accept and Upward',
    downside:
      'Conditional. Still pursued through Accept and Upward, so a failed ' +
      'upgrade leaves you with your current seat only if you have reported and ' +
      'paid the necessary fee at the TFC; under procedure item 11, ' +
      'candidates eligible under the Government school 7.5% preferential ' +
      'treatment, First Generation graduate scholarship scheme, and PMSS ' +
      'must necessarily report to the colleges for admission but need not pay ' +
      'necessary fees; otherwise the allotment is cancelled and you lose the seat.',
  },
  risk: {
    label: 'Risk',
    probability_band: '12% to 45%',
    objective:
      'Highest quality colleges that are a genuine stretch for your rank. Large gain ' +
      'if it lands.',
    tnea_mechanism: 'Decline and Upward, or declining to a later round',
    downside:
      'Real. If you decline your seat and the upgrade does not arrive, the official ' +
      'procedure moves you to the next round without the declined seat, and you may ' +
      'end up with a weaker college or none.',
  },
}

// Mechanism used when a candidate has no current allotment: Accept/Decline-Upward
// do not apply because there is no seat to retain or decline. The official
// no-seat option is "Upward or move to next round"; Round 3 is the last general
// round so no Round 4 is promised, and the terminal-round consequence is uncertain.
export const NO_ALLOTMENT_MECHANISM = 'Upward or move to next round'

// Mechanism for a stay verdict: no upward/decline action is recommended
// when the engine advises staying with the current allotment (requirement H3).
const STAY_MECHANISM = 'Stay with current allotment'

const UNSCORED_EXPLANATION =
  'These colleges are reachable for your rank and their NIRF rank band is verified, ' +
  'but NIRF publishes no placement or laboratory figures for them (it publishes ' +
  'per-institute data only down to rank 200). They are listed so you can see them, ' +
  'without a quality score that would look comparable to a fully measured college.'

const DISCLAIMER =
  'Probabilities are estimates derived from officially published TNEA 2026 closing ' +
  'ranks and round-wise vacancy figures. They are not guarantees. Actual allotment ' +
  'also depends on your own choice ordering and on how other candidates behave in ' +
  'the same round. Always confirm against tneaonline.org.'


function candidateRows(
  store,
  studentRank,
  community,
  targetRound,
  branchFilter,
  choiceOrder = null,
  currentCollegeCode = null,
  currentBranchCode = null,
) {
  const scored = []
  const unscored = []

  // Build the set of allowable upward targets from choice order.
  let upwardTargets = null
  if (
    choiceOrder !== null &&
    currentCollegeCode !== null &&
    currentBranchCode !== null
  ) {
    const currentKey = [
      currentCollegeCode,
      currentBranchCode.trim().toUpperCase(),
    ]
    let currentPosition = null
    for (let i = 0; i < choiceOrder.length; i++) {
      const pref = choiceOrder[i]
      const prefKey = [pref.college_code, pref.branch_code.trim().toUpperCase()]
      if (
        prefKey[0] === currentKey[0] &&
        prefKey[1] === currentKey[1]
      ) {
        currentPosition = i
        break
      }
    }
    if (currentPosition !== null) {
      // Only choices strictly above the current allotment are upward targets.
      upwardTargets = new Set()
      for (let i = 0; i < currentPosition; i++) {
        const pref = choiceOrder[i]
        upwardTargets.add([
          pref.college_code,
          pref.branch_code.trim().toUpperCase(),
        ].join('|'))
      }
    } else {
      // A provided choice order that does not contain the current allotment
      // (including an empty order) must never unlock unrestricted upward
      // candidates. Restrict to nothing so no upward move is advised.
      upwardTargets = new Set()
    }
  }

  for (const college of store.recommendableColleges()) {
    const code = college.college_code
    const quality = scoreCollege(college)
    const scorable = quality.scorable === true

    for (const branch of college.branches || []) {
      if (branchFilter && !branchFilter.has(branch)) continue
      // If upward targets are restricted, skip targets below current allotment.
      if (upwardTargets !== null) {
        const targetKey = `${code}|${branch.trim().toUpperCase()}`
        if (!upwardTargets.has(targetKey)) continue
      }
      const admission = estimate(store, code, branch, community, studentRank, targetRound)
      if (!admission) continue
      const row = {
        college_code: code,
        college_name: college.display_name,
        official_college_name: college.official_name,
        city: college.city ?? null,
        institution_type: college.institution_type,
        data_confidence: college.data_confidence,
        nirf: college.nirf ?? null,
        fee_band: college.fee_band,
        branch_code: branch,
        branch_name: store.branchName(branch),
        quality,
        admission,
      }
      ;(scorable ? scored : unscored).push(row)
    }
  }

  return [scored, unscored]
}

function currentAllotmentView(store, collegeCode, branchCode) {
  if (!collegeCode) return null

  const indexed = store.collegeFromIndex(collegeCode)
  if (!indexed) {
    return {
      known: false,
      college_code: Number(collegeCode),
      message:
        `College code ${collegeCode} is not in the official TNEA 2026 general ` +
        'academic list.',
    }
  }

  const full = store.college(collegeCode)
  const quality = full ? scoreCollege(full) : null
  const scorable = quality && quality.scorable

  return {
    known: true,
    college_code: Number(collegeCode),
    college_name: indexed.display_name,
    official_college_name: indexed.official_name,
    branch_code: branchCode ?? null,
    branch_name: branchCode ? store.branchName(branchCode) : null,
    institution_type: indexed.institution_type,
    data_confidence: indexed.data_confidence,
    quality: quality,
    quality_unavailable_reason: scorable
      ? null
      : full
        ? quality.unscorable_reason
        : 'This college has no NIRF presence, so no verified placement, laboratory ' +
          'or ranking data exists for it. Its quality cannot be scored, and this tool ' +
          'will not invent a number for it.',
  }
}

function expectedValue(mode, targetQuality, probability, currentQuality) {
  if (mode === 'safe' || mode === 'optimal') {
    // Accept and Upward: a failed upgrade leaves the existing seat intact.
    if (currentQuality === null || currentQuality === undefined) {
      return {
        expected_quality: null,
        explanation:
          'Expected value needs the quality of your current seat, which cannot be ' +
          'scored for that college.',
      }
    }
    const ev = probability * targetQuality + (1 - probability) * currentQuality
    return {
      expected_quality: pyRound(ev, 2),
      fallback_quality: pyRound(currentQuality, 2),
      explanation:
        'Under Accept and Upward, a failed upgrade keeps your current seat ' +
        'only if you report to the TFC and pay any fee due; under procedure ' +
        'item 11, eligible candidates report but need not pay necessary ' +
        'fees; otherwise the allotment is cancelled and you lose the seat.',
    }
  }
  return {
    expected_quality: null,
    explanation:
      'Not quantified. This path involves declining your seat, and the official ' +
      'procedure then moves you to the next round without it. ' +
      'Note: Round 3 is the last general counselling round; the procedure does not ' +
      'state what happens after a declined seat or a failed upward movement at ' +
      'Round 3, so that terminal-round consequence is uncertain and is not ' +
      'presented as confirmed policy. The outcome of that round depends on other ' +
      "candidates' choices and cannot be estimated honestly from published data.",
  }
}

function pick(mode, rows, limit) {
  let pool
  if (mode === 'safe') {
    pool = rows.filter((r) => r.admission.probability >= SAFE_MIN)
    pool.sort(
      (a, b) =>
        b.quality.quality_score - a.quality.quality_score ||
        b.admission.probability - a.admission.probability
    )
  } else if (mode === 'optimal') {
    pool = rows.filter(
      (r) => r.admission.probability >= OPTIMAL_MIN && r.admission.probability < SAFE_MIN
    )
    pool.sort(
      (a, b) =>
        b.quality.quality_score * b.admission.probability -
        a.quality.quality_score * a.admission.probability
    )
  } else {
    pool = rows.filter(
      (r) => r.admission.probability >= RISK_MIN && r.admission.probability < OPTIMAL_MIN
    )
    pool.sort(
      (a, b) =>
        b.quality.quality_score - a.quality.quality_score ||
        b.admission.probability - a.admission.probability
    )
  }
  return pool.slice(0, limit)
}

function verdict(mode, picks, current, choiceOrder = null, currentRound = null) {
  const upliftNeeded = UPLIFT_NEEDED[mode]
  const mechanism = MODE_DEFINITIONS[mode].tnea_mechanism
  const choiceOrderProvided = choiceOrder !== null
  const isTerminalRound = currentRound === 3

  // Terminal-round note appended when a decline/next-round consequence is
  // discussed. The official procedure describes 3 rounds and does not state the
  // consequence after Round 3, so we never promise a next general round at R3.
  const terminalNote =
    isTerminalRound
      ? ' Round 3 is the last general counselling round; the official procedure ' +
        'does not state a general next round after Round 3, and the consequence of ' +
        'a declined seat or a failed upward movement at Round 3 is not confirmed ' +
        'by the published procedure.'
      : ''

  // --- No current allotment and no picks: distinct no-allotment advice ---
  // Checked before "no picks" so a candidate without a seat always gets
  // no_allotment, even when no colleges pass the probability filter.
  if (!picks.length && current === null) {
    return {
      action: 'no_allotment',
      headline: 'No current allotment - upward or move to next round',
      target: null,
      target_quality: null,
      probability: null,
      expected_value: null,
      tnea_mechanism: NO_ALLOTMENT_MECHANISM,
      reasoning:
        'You do not have a current allotment, so Accept and Upward / Decline ' +
        'and Upward mechanisms do not apply. Under the official \'Upward or ' +
        'move to next round\' option you can opt for upward movement: if a ' +
        'seat becomes available during upward movement it will be allotted ' +
        'to you; if no seats are available during upward movement, you will ' +
        'be moved to the next round. Round 3 is the last general counselling ' +
        'round, so no Round 4 is promised and the consequence after upward ' +
        'movement fails at Round 3 is not stated by the official procedure.' +
        terminalNote,
    }
  }

  if (!picks.length) {
    return {
      action: 'stay',
      headline: 'No option in this band',
      reasoning:
        'No college and branch combination falls in this probability band for your ' +
        'rank, community and round, so there is nothing to move up to here.',
      tnea_mechanism: STAY_MECHANISM,
      downside:
        'Stay: you keep your current allotment. No college in this probability ' +
        'band for your rank, community and round, so there is nothing to move up ' +
        'to here.',
    }
  }

  const best = picks[0]
  const targetQuality = best.quality.quality_score
  const probability = best.admission.probability

  let currentQuality = null
  if (
    current &&
    current.quality &&
    current.quality.quality_score !== null &&
    current.quality.quality_score !== undefined
  ) {
    currentQuality = current.quality.quality_score
  }

  const ev = expectedValue(mode, targetQuality, probability, currentQuality)
  const target = `${best.college_name} - ${best.branch_name}`

  // --- No current allotment but there ARE picks → no_allotment with target ---
  if (current === null) {
    return {
      action: 'no_allotment',
      headline: 'No current allotment - upward or move to next round',
      target,
      target_quality: targetQuality,
      probability,
      expected_value: ev,
      tnea_mechanism: NO_ALLOTMENT_MECHANISM,
      reasoning:
        'You do not have a current allotment, so Accept and Upward / Decline ' +
        'and Upward mechanisms do not apply. Under the official \'Upward or ' +
        'move to next round\' option you can opt for upward movement: if a ' +
        'seat becomes available during upward movement it will be allotted ' +
        'to you; if no seats are available during upward movement, you will ' +
        'be moved to the next round. Round 3 is the last general counselling ' +
        'round, so no Round 4 is promised and the consequence after upward ' +
        'movement fails at Round 3 is not stated by the official procedure.' +
        terminalNote +
        ' This is the strongest option in this band for your rank and ' +
        'community; choose a college based on your own preference list.',
    }
  }

  if (currentQuality === null) {
    return {
      action: 'compare_not_possible',
      headline: 'Cannot compare against your current seat',
      target,
      target_quality: targetQuality,
      probability,
      expected_value: ev,
      tnea_mechanism: mechanism,
      reasoning:
        'Your current college has no verified NIRF, placement or laboratory data, so ' +
        'a like-for-like quality comparison is not possible. The option shown is the ' +
        'strongest in this band, but whether it is an upgrade for you cannot be ' +
        'established from official data.',
    }
  }

  const uplift = targetQuality - currentQuality

  // Without choice order, upward reachability cannot be determined — do not
  // recommend upward movement (requirement C3.6).
  if (choiceOrder === null) {
    return {
      action: 'stay',
      headline: 'Stay with your current allotment',
      target,
      target_quality: targetQuality,
      current_quality: currentQuality,
      quality_uplift: pyRound(uplift, 2),
      probability,
      expected_value: ev,
      tnea_mechanism: STAY_MECHANISM,
      downside:
        'Stay: you keep your current allotment. Upward reachability cannot be ' +
        'determined without your submitted choice order, so no specific college ' +
        'is offered as an upward-movement target.',
      reasoning:
        `The best option in this band scores ${pyFixed(targetQuality, 1)} against your ` +
        `current ${pyFixed(currentQuality, 1)}. Upward reachability cannot be determined ` +
        'without your submitted choice order, so no specific college is offered ' +
        'as an upward-movement target. Provide your choice order to enable ' +
        'upward-movement advice.',
    }
  }

  if (uplift < upliftNeeded) {
    return {
      action: 'stay',
      headline: 'Stay with your current allotment',
      target,
      target_quality: targetQuality,
      current_quality: currentQuality,
      quality_uplift: pyRound(uplift, 2),
      probability,
      expected_value: ev,
      tnea_mechanism: STAY_MECHANISM,
      downside:
        'Stay: you keep your current allotment. The best upgrade in this band is ' +
        'below this mode\'s quality-gain threshold, so moving is not worth the ' +
        'effort or the fee.',
      reasoning:
        `The best option in this band scores ${pyFixed(targetQuality, 1)} against your ` +
        `current ${pyFixed(currentQuality, 1)}, a gain of only ${pyFixed(uplift, 1)} ` +
        `points. That is below the ${pyFixed(upliftNeeded, 0)}-point threshold this ` +
        'mode uses, so moving is not worth the effort or the fee.',
    }
  }

  if (mode === 'risk') {
    // At the terminal round (R3) there is no general next round to fall back
    // to, and the procedure does not state the consequence of a declined seat
    // at Round 3. Do not advise declining a seat at R3.
    if (isTerminalRound) {
      return {
        action: 'stay',
        headline: 'Stay with your current allotment',
        target,
        target_quality: targetQuality,
        current_quality: currentQuality,
        quality_uplift: pyRound(uplift, 2),
        probability,
        expected_value: ev,
        tnea_mechanism: STAY_MECHANISM,
        downside:
          'Stay: you keep your current allotment. We do not advise ' +
          'declining your seat at Round 3 because Round 3 is the last ' +
          'general counselling round and the official procedure does not ' +
          'state what happens to a declined seat at Round 3.',
        reasoning:
          `${best.college_name} scores ${pyFixed(targetQuality, 1)} against your current ` +
          `${pyFixed(currentQuality, 1)}, a gain of ${pyFixed(uplift, 1)} points, but the ` +
          `estimated chance is only ${pyPercent0(probability)}. Pursuing it would ` +
          'mean declining your current seat. At Round 3 there is no general next ' +
          'round to fall back to if the upgrade does not arrive, and the official ' +
          'procedure does not state the terminal-round consequence. We therefore ' +
          'do not advise declining at Round 3.',
      }
    }
    return {
      action: 'move_up_with_risk',
      headline: 'Worth a gamble, with a real downside',
      target,
      target_quality: targetQuality,
      current_quality: currentQuality,
      quality_uplift: pyRound(uplift, 2),
      probability,
      expected_value: ev,
      tnea_mechanism: mechanism,
      reasoning:
        `${best.college_name} scores ${pyFixed(targetQuality, 1)} against your current ` +
        `${pyFixed(currentQuality, 1)}, a gain of ${pyFixed(uplift, 1)} points, but the ` +
        `estimated chance is only ${pyPercent0(probability)}. Pursuing it means ` +
        'declining your current seat, and if the upgrade does not arrive the official ' +
        'procedure moves you to the next round without it.' +
        terminalNote,
    }
  }

  return {
    action: 'move_up',
    headline: 'Move up',
    target,
    target_quality: targetQuality,
    current_quality: currentQuality,
    quality_uplift: pyRound(uplift, 2),
    probability,
    expected_value: ev,
    tnea_mechanism: mechanism,
    reasoning:
      `${best.college_name} scores ${pyFixed(targetQuality, 1)} against your current ` +
      `${pyFixed(currentQuality, 1)}, a gain of ${pyFixed(uplift, 1)} points, with an ` +
      `estimated ${pyPercent0(probability)} chance. Under Accept and Upward your existing ` +
      'allotment is retained only if you report to the TFC and pay any fee due; ' +
      'under procedure item 11, eligible candidates report but need not pay ' +
      'necessary fees; non-reporting or non-payment cancels the allotment and ' +
      'you lose the seat.',
  }
}

export function recommend(
  store,
  {
    cutoff_mark,
    rank,
    community,
    current_round,
    current_college_code = null,
    current_branch_code = null,
    branches = null,
    choice_order = null,
    limit = 10,
  }
) {
  // Round validation: only officially published rounds are supported.
  // C1: Round 4 (and any other unpublished round) produces no recommendations.
  if (!ROUNDS_WITH_OFFICIAL_DATA.includes(current_round)) {
    const emptyModes = {}
    for (const mode of ['safe', 'optimal', 'risk']) {
      emptyModes[mode] = {
        definition: MODE_DEFINITIONS[mode],
        verdict: {
          action: 'stay',
          headline: 'No option in this band',
          reasoning:
            `Round ${current_round} is not a published TNEA 2026 general ` +
            `academic round. Published rounds: [${ROUNDS_WITH_OFFICIAL_DATA.join(', ')}].`,
          tnea_mechanism: MODE_DEFINITIONS[mode].tnea_mechanism,
        },
        options: [],
        option_count: 0,
      }
    }
    return {
      input: {
        cutoff_mark,
        rank,
        community,
        current_round,
        current_college_code,
        current_branch_code,
        choice_order,
        branch_filter: null,
      },
      current_allotment: currentAllotmentView(store, current_college_code, current_branch_code),
      modes: emptyModes,
      unscored_available_options: {
        explanation: UNSCORED_EXPLANATION,
        options: [],
        option_count: 0,
      },
      candidates_evaluated: 0,
      scored_candidates: 0,
      unscored_candidates: 0,
      warnings: [
        `TNEA has published rounds [${ROUNDS_WITH_OFFICIAL_DATA.join(', ')}] for the 2026 ` +
          `general academic stream. Round ${current_round} is not supported.`,
      ],
      disclaimer: DISCLAIMER,
    }
  }

  // Whether upward-target filtering is active (a choice order was provided together
  // with a current allotment). When active, an empty rows list means filtering removed
  // every candidate — official evidence may exist but nothing is reachable upward.
  const upwardFilteringActive =
    choice_order !== null &&
    current_college_code !== null &&
    current_branch_code !== null

  const branchFilter = branches && branches.length ? new Set(branches) : null
  const [rows, unscored] = candidateRows(
    store,
    rank,
    community,
    current_round,
    branchFilter,
    choice_order,
    current_college_code,
    current_branch_code,
  )
  const current = currentAllotmentView(store, current_college_code, current_branch_code)

  // Choice-order validation (C5): a provided order that does not contain the
  // current allotment must never unlock unrestricted upward candidates. candidateRows
  // already restricts upwardTargets to empty; here we surface a clear warning.
  let choiceOrderWarning = null
  if (
    choice_order !== null &&
    current_college_code !== null &&
    current_branch_code !== null
  ) {
    const currentKey = [
      current_college_code,
      String(current_branch_code).trim().toUpperCase(),
    ]
    const containsCurrent = choice_order.some(
      (p) =>
        p.college_code === currentKey[0] &&
        String(p.branch_code).trim().toUpperCase() === currentKey[1]
    )
    if (!containsCurrent) {
      choiceOrderWarning =
        'Your current allotment is not in your submitted choice order, so ' +
        'upward reachability cannot be judged and no upward candidates are ' +
        'unlocked. Include your current allotment in the choice order to ' +
        'receive upward-movement advice.'
    }
  }

  const modes = {}
  for (const mode of ['safe', 'optimal', 'risk']) {
    const picks = pick(mode, rows, limit)
    modes[mode] = {
      definition: MODE_DEFINITIONS[mode],
      verdict: verdict(mode, picks, current, choice_order, current_round),
      options: picks,
      option_count: picks.length,
    }
  }

  unscored.sort((a, b) => b.admission.probability - a.admission.probability)
  const reachableUnscored = unscored
    .filter((r) => r.admission.probability >= RISK_MIN)
    .slice(0, limit)

  const warnings = []
  if (current_round === 1) {
    warnings.push(
      'Seats available before round 1 are reconstructed as (seats vacant after round 1 ' +
        "+ seats allotted in round 1), because TNEA's only online pre-round seat matrix " +
        'is from 2023.'
    )
  }
  if (!rows.length) {
    if (upwardFilteringActive) {
      if (choice_order && choice_order.length === 0) {
        warnings.push(
          'Your choice order is empty, so no upward targets can be reached. ' +
            'Add colleges ranked above your current allotment to receive ' +
            'upward-movement advice.'
        )
      } else if (
        !choice_order.some(
          (p) =>
            p.college_code === current_college_code &&
            String(p.branch_code).trim().toUpperCase() ===
              String(current_branch_code).trim().toUpperCase()
        )
      ) {
        // Current allotment not in the order: covered by choiceOrderWarning below.
      } else {
        warnings.push(
          'Your current allotment is ranked first in your choice order, so ' +
            'there are no choices above it to move up to. Rank other colleges ' +
            'above it to receive upward-movement advice.'
        )
      }
    } else {
      warnings.push(
        'No college and branch combination had official closing-rank evidence for this ' +
          'community and round, so no recommendation could be produced.'
      )
    }
  }
  if (choiceOrderWarning) {
    warnings.push(choiceOrderWarning)
  }

  return {
    input: {
      cutoff_mark,
      rank,
      community,
      current_round,
      current_college_code,
      current_branch_code,
      choice_order: choice_order,
      branch_filter: branchFilter ? [...branchFilter].sort() : null,
    },
    current_allotment: current,
    modes,
    unscored_available_options: {
      explanation: UNSCORED_EXPLANATION,
      options: reachableUnscored,
      option_count: reachableUnscored.length,
    },
    candidates_evaluated: rows.length + unscored.length,
    scored_candidates: rows.length,
    unscored_candidates: unscored.length,
    warnings,
    cutoff_mark_note:
      'cutoff_mark is accepted and echoed back for reference only. It is not ' +
      'used in the probability or scoring model: admission probability is driven ' +
      'by your TNEA rank relative to the officially published closing rank for the ' +
      'reference round, together with seat availability. Do not treat cutoff_mark ' +
      "as a cutoff for eligibility.",
    disclaimer: DISCLAIMER,
  }
}
