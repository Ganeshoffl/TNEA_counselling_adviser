/** Permanent JavaScript regression tests for the TNEA counselling engine (C1-C6, H3, H4).
 *
 * Mirrors tests/test_engine_regression.py so the Python and JS engines stay in step.
 * Run with:  node --test tests/test_engine_regression.mjs
 * These tests are also invoked by scripts/verify.sh when node is available.
 */

import { test } from 'node:test'
import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')
const DATA = join(ROOT, 'frontend', 'public', 'data')

// Import the JS engine modules directly (same seam used by scripts/parity_js.mjs)
const { createStore } = await import('../frontend/src/engine/dataStore.js')
const { recommend } = await import('../frontend/src/engine/engine.js')
const { SUPPORTED_ROUNDS, ROUNDS_WITH_OFFICIAL_DATA } = await import('../frontend/src/engine/dataStore.js')

function load(name) {
  return JSON.parse(readFileSync(join(DATA, name), 'utf8'))
}

const store = createStore({
  meta: load('meta.json'),
  colleges: load('colleges.json'),
  index: load('college-index.json'),
  cutoffs: load('cutoffs.json'),
  seats: load('seats.json'),
  branches: load('branches.json'),
})

function rec(opts = {}) {
  const defaults = {
    cutoff_mark: 170.0,
    rank: 60000,
    community: 'MBC',
    current_round: 2,
    current_college_code: null,
    current_branch_code: null,
    choice_order: null,
    branches: null,
    limit: 10,
  }
  return recommend(store, { ...defaults, ...opts })
}

function modeBlock(r, mode) {
  return r.modes[mode].verdict
}

// ---------------------------------------------------------------------------
// C1: Round 4 is rejected everywhere
// ---------------------------------------------------------------------------

test('C1: supported rounds are [1, 2, 3]', () => {
  assert.deepStrictEqual(SUPPORTED_ROUNDS, [1, 2, 3])
  assert.deepStrictEqual(ROUNDS_WITH_OFFICIAL_DATA, [1, 2, 3])
})

test('C1: engine returns zero options for Round 4', () => {
  const r = rec({
    current_round: 4,
    current_college_code: 2718,
    current_branch_code: 'CS',
  })
  const total = Object.values(r.modes).reduce((sum, m) => sum + m.option_count, 0)
  assert.strictEqual(total, 0)
})

test('C1: engine warns about Round 4', () => {
  const r = rec({
    current_round: 4,
    current_college_code: 2718,
    current_branch_code: 'CS',
  })
  assert.ok(r.warnings.length > 0, 'Round 4 engine profile must carry a warning')
  assert.ok(
    r.warnings.some((w) => w.includes('Round 4') || w.includes('not supported')),
    'warning must mention Round 4 / not supported'
  )
})

// ---------------------------------------------------------------------------
// C2: Round 3 risk never promises unconditional next general round
// ---------------------------------------------------------------------------

// Reproduced audit profile: rank=150000, community=SC, current=5/CS, round=3,
// with a choice order that places a reachable upward target above the current
// allotment. Before the fix this returned move_up_with_risk and advised
// declining the seat with a "moved to the next round" promise at R3.
const R3_RISK_PROFILE = {
  cutoff_mark: 150.0,
  rank: 150000,
  community: 'SC',
  current_round: 3,
  current_college_code: 5,
  current_branch_code: 'CS',
  choice_order: [
    { college_code: 2006, branch_code: 'CS' },
    { college_code: 2718, branch_code: 'CS' },
    { college_code: 5, branch_code: 'CS' },
  ],
}

test('C2: R3 risk verdict does not advise decline or promise next round', () => {
  const r = rec(R3_RISK_PROFILE)
  const v = modeBlock(r, 'risk')
  const reasoning = v.reasoning.toLowerCase()
  // At the terminal round there is no general next round to fall back to, so
  // the engine must not advise declining the seat.
  assert.strictEqual(
    v.action,
    'stay',
    `R3 risk must stay at R3, got: ${v.action}`
  )
  assert.ok(
    !reasoning.includes('moves you to the next round'),
    `R3 risk must not promise a next general round; got: ${v.reasoning}`
  )
  assert.ok(!reasoning.includes('will be moved to the next round'))
  assert.ok(!reasoning.includes('round 4'), 'R3 risk must not promise Round 4')
  assert.ok(
    reasoning.includes('do not advise declining at round 3'),
    `R3 risk should explain why decline is not advised, got: ${v.reasoning}`
  )
})

test('C2: R2 risk still advises decline (decline not banned before R3)', () => {
  const r = rec({
    ...R3_RISK_PROFILE,
    current_round: 2,
  })
  assert.strictEqual(modeBlock(r, 'risk').action, 'move_up_with_risk')
})

// ---------------------------------------------------------------------------
// C3: Upward reachability requires verified choice-order reachability
// ---------------------------------------------------------------------------

test('C3: without choice order, no upward reachability claim', () => {
  const r = rec({
    current_round: 2,
    current_college_code: 2718,
    current_branch_code: 'CS',
  })
  for (const mode of ['safe', 'optimal', 'risk']) {
    const v = modeBlock(r, mode)
    const mech = v.tnea_mechanism || ''
    if (mech.includes('Accept and Upward')) {
      assert.ok(
        v.reasoning.toLowerCase().includes('choice order'),
        `C3: ${mode} claims upward reachability without choice order reference`
      )
    }
  }
})

test('C3: higher preference reachable with choice order', () => {
  const r = rec({
    current_round: 2,
    current_college_code: 2,
    current_branch_code: 'CS',
    choice_order: [{ college_code: 5, branch_code: 'CS' }, { college_code: 2, branch_code: 'CS' }],
  })
  for (const mode of ['safe', 'optimal', 'risk']) {
    const pickCodes = r.modes[mode].options.map((o) => [o.college_code, o.branch_code])
    if (pickCodes.length > 0) {
      assert.ok(
        pickCodes.some((c) => c[0] === 5 && c[1] === 'CS'),
        `C3: ${mode} higher preference (5, CS) not reachable despite being above current in choice order`
      )
    }
  }
})

test('C3: lower preference not reachable with choice order', () => {
  const r = rec({
    current_round: 2,
    current_college_code: 2,
    current_branch_code: 'CS',
    choice_order: [{ college_code: 2, branch_code: 'CS' }, { college_code: 5, branch_code: 'CS' }],
  })
  for (const mode of ['safe', 'optimal', 'risk']) {
    const pickCodes = r.modes[mode].options.map((o) => [o.college_code, o.branch_code])
    assert.ok(
      !pickCodes.some((c) => c[0] === 5 && c[1] === 'CS'),
      `C3: ${mode} lower preference (5, CS) incorrectly reachable`
    )
  }
})

// ---------------------------------------------------------------------------
// C4: Confirmation-option contract distinguishes counselling states
// ---------------------------------------------------------------------------

test('C4: no allotment -> no_allotment action, neutral mechanism', () => {
  const r = rec({ current_round: 1 })
  for (const mode of ['safe', 'optimal', 'risk']) {
    const v = modeBlock(r, mode)
    assert.strictEqual(v.action, 'no_allotment')
    const mech = v.tnea_mechanism || ''
    assert.ok(!mech.includes('Accept and Upward'))
    assert.ok(!mech.includes('Decline and Upward'))
  }
})

test('C4: no automatic supplementary counselling enrollment', () => {
  const r = rec({
    cutoff_mark: 180.0,
    rank: 50000,
    community: 'OC',
    current_round: 3,
    current_college_code: 2718,
    current_branch_code: 'CS',
  })
  const reasoning = modeBlock(r, 'risk').reasoning.toLowerCase()
  assert.ok(
    !(reasoning.includes('supplementary') && reasoning.includes('eligible')),
    'C4: Risk verdict implies automatic supplementary counselling eligibility'
  )
})

test('C4: allotment mechanism is a valid known mechanism', () => {
  const r = rec({
    current_round: 2,
    current_college_code: 2718,
    current_branch_code: 'CS',
  })
  const valid = new Set([
    'Accept and Upward',
    'Decline and Upward, or declining to a later round',
    'Choose in this round',
    'Stay with current allotment',
  ])
  for (const mode of ['safe', 'optimal', 'risk']) {
    const mech = modeBlock(r, mode).tnea_mechanism || ''
    assert.ok(valid.has(mech), `C4: ${mode} has unexpected mechanism: ${mech}`)
  }
})

// ---------------------------------------------------------------------------
// C5: No-allotment candidates never get Accept/Decline-upward mechanisms
// ---------------------------------------------------------------------------

test('C5: no-allotment candidates never get upward mechanisms', () => {
  const r = rec({ current_round: 1 })
  assert.strictEqual(r.current_allotment, null)
  for (const mode of ['safe', 'optimal', 'risk']) {
    const mech = modeBlock(r, mode).tnea_mechanism || ''
    assert.ok(!mech.includes('Accept and Upward'))
    assert.ok(!mech.includes('Decline and Upward'))
    assert.ok(!mech.includes('Decline and move to next round'))
  }

  const r3 = rec({ current_round: 3 })
  assert.strictEqual(r3.current_allotment, null)
  for (const mode of ['safe', 'optimal', 'risk']) {
    const mech = modeBlock(r3, mode).tnea_mechanism || ''
    assert.ok(!mech.includes('Accept and Upward'))
    assert.ok(!mech.includes('Decline and Upward'))
  }
})

// ---------------------------------------------------------------------------
// C6: No future-round evidence leakage
// ---------------------------------------------------------------------------

test('C6: R1 target uses no future evidence when R1 absent', () => {
  const keysNoR1 = Object.entries(store.cutoffs).filter(
    ([, v]) => 2 in v && 3 in v && !(1 in v)
  )
  assert.ok(keysNoR1.length > 0, 'Need at least one key with R2/R3 but no R1 cutoff')
  const [c, b, comm] = keysNoR1[0][0].split('|')
  const [_recVal, usedRound] = store.referenceCutoff(Number(c), b, comm, 1)
  assert.strictEqual(usedRound, null, `C6: referenceCutoff(target=1) used round ${usedRound} future evidence when R1 absent`)
})

test('C6: R2 target uses no future evidence when R2 absent', () => {
  const keysNoR2 = Object.entries(store.cutoffs).filter(
    ([, v]) => 3 in v && !(1 in v) && !(2 in v)
  )
  assert.ok(keysNoR2.length > 0, 'Need at least one key with R3 but no R1/R2 cutoff')
  const [c, b, comm] = keysNoR2[0][0].split('|')
  const [_recVal, usedRound] = store.referenceCutoff(Number(c), b, comm, 2)
  assert.strictEqual(usedRound, null, `C6: referenceCutoff(target=2) used round ${usedRound} future evidence when R2 absent`)
})

test('C6: R1 options use only R1-or-earlier evidence', () => {
  const r = rec({ current_round: 1 })
  for (const mode of ['safe', 'optimal', 'risk']) {
    for (const o of r.modes[mode].options) {
      const er = o.admission.evidence_round
      if (er !== null && er !== undefined) {
        assert.ok(er <= 1, `C6: R1 option ${o.college_code}-${o.branch_code} uses round ${er} evidence`)
      }
    }
  }
})

// ---------------------------------------------------------------------------
// H3: Stay verdict does not recommend upward/decline
// ---------------------------------------------------------------------------

test('H3: stay verdict neutral mechanism', () => {
  const r = rec({
    cutoff_mark: 180.0,
    rank: 50000,
    community: 'OC',
    current_round: 3,
    current_college_code: 2718,
    current_branch_code: 'CS',
  })
  for (const mode of ['safe', 'optimal', 'risk']) {
    const v = modeBlock(r, mode)
    if (v.action === 'stay') {
      assert.strictEqual(v.tnea_mechanism, 'Stay with current allotment', `H3: ${mode} action=stay has mechanism '${v.tnea_mechanism}'`)
    }
  }
})

// ---------------------------------------------------------------------------
// H4: Unknown college code produces unknown-code verdict
// ---------------------------------------------------------------------------

test('H4: unknown college code 9999', () => {
  const r = rec({
    cutoff_mark: 180.0,
    rank: 20000,
    community: 'OC',
    current_round: 2,
    current_college_code: 9999,
    current_branch_code: 'CS',
  })
  const cur = r.current_allotment
  assert.ok(cur && cur.known === false)
  const msg = cur.message || ''
  assert.ok(msg.includes('not in the official TNEA 2026 general academic list'), `H4: unexpected message: ${msg}`)
  assert.ok(!msg.includes('no verified NIRF'))
  assert.ok(!msg.toLowerCase().includes('no nirf data'))
})
