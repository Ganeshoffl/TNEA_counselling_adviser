/** Engine behaviour tests for choice_order (JavaScript mirror).
 *
 * Mirrors tests/test_choice_order_engine.py so the Python and JS engines agree
 * on upward-movement reachability from a submitted choice order.
 *
 * Run with:  node --test tests/test_choice_order_engine.mjs
 */

import { test } from 'node:test'
import assertStrict from 'node:assert'
import { recommend } from '../frontend/src/engine/engine.js'
import { createStore } from '../frontend/src/engine/dataStore.js'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')
const DATA = join(ROOT, 'frontend', 'public', 'data')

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

const BASE_OPTS = {
  cutoff_mark: 170.0,
  rank: 60000,
  community: 'MBC',
  current_round: 2,
  limit: 10,
}

function run(opts) {
  return recommend(store, { ...BASE_OPTS, ...opts })
}

function actions(r) {
  return {
    safe: r.modes.safe.verdict.action,
    optimal: r.modes.optimal.verdict.action,
    risk: r.modes.risk.verdict.action,
  }
}

function pickCodes(r) {
  const codes = new Set()
  for (const mode of ['safe', 'optimal', 'risk']) {
    for (const o of r.modes[mode].options) {
      codes.add(`${o.college_code}|${o.branch_code}`)
    }
  }
  return codes
}

test('current at position 1: nothing above', () => {
  const r = run({
    current_college_code: 2,
    current_branch_code: 'CS',
    choice_order: [{ college_code: 2, branch_code: 'CS' }],
  })
  assertStrict.deepStrictEqual(actions(r), {
    safe: 'stay',
    optimal: 'stay',
    risk: 'stay',
  })
  assertStrict.deepStrictEqual([...pickCodes(r)], [])
})

test('current at position 2: one above', () => {
  const r = run({
    current_college_code: 2,
    current_branch_code: 'CS',
    choice_order: [
      { college_code: 5, branch_code: 'CS' },
      { college_code: 2, branch_code: 'CS' },
    ],
  })
  const codes = pickCodes(r)
  assertStrict.ok(codes.has('5|CS'), 'choice above current should be reachable')
})

test('current at position 3: two above', () => {
  const r = run({
    current_college_code: 2,
    current_branch_code: 'CS',
    choice_order: [
      { college_code: 5, branch_code: 'CS' },
      { college_code: 1419, branch_code: 'EC' },
      { college_code: 2, branch_code: 'CS' },
    ],
  })
  const codes = pickCodes(r)
  assertStrict.ok(codes.has('5|CS'), 'first choice above current should be reachable')
  assertStrict.ok(
    codes.has('1419|EC'),
    'second choice above current should be reachable'
  )
  assertStrict.ok(!codes.has('2|CS'), 'current allotment is not an upward target')
})

test('no choice order: insufficient information', () => {
  const r = run({
    current_college_code: 2,
    current_branch_code: 'CS',
  })
  for (const mode of ['safe', 'optimal', 'risk']) {
    const v = r.modes[mode].verdict
    assertStrict.strictEqual(v.action, 'stay')
    assertStrict.ok(
      v.reasoning.includes('without your submitted choice order'),
      `${mode}: should cite missing choice order`
    )
  }
})

test('invalid college code in choice order: no crash', () => {
  const r = run({
    current_college_code: 2,
    current_branch_code: 'CS',
    choice_order: [
      { college_code: 999999, branch_code: 'CS' },
      { college_code: 2, branch_code: 'CS' },
    ],
  })
  assertStrict.deepStrictEqual(actions(r), {
    safe: 'stay',
    optimal: 'stay',
    risk: 'stay',
  })
  assertStrict.ok(!pickCodes(r).has('999999|CS'))
})

test('choice below current is not upward', () => {
  const r = run({
    current_college_code: 2,
    current_branch_code: 'CS',
    choice_order: [
      { college_code: 2, branch_code: 'CS' },
      { college_code: 5, branch_code: 'CS' },
    ],
  })
  assertStrict.ok(!pickCodes(r).has('5|CS'))
})

test('empty choice order does not unlock unrestricted upward candidates', () => {
  const r = run({
    current_college_code: 2,
    current_branch_code: 'CS',
    choice_order: [],
  })
  assertStrict.deepStrictEqual(actions(r), {
    safe: 'stay',
    optimal: 'stay',
    risk: 'stay',
  })
  assertStrict.deepStrictEqual([...pickCodes(r)], [])
  assertStrict.ok(
    r.warnings.some((w) => w.includes('not in your submitted choice order')),
    `expected missing-current warning, got: ${JSON.stringify(r.warnings)}`
  )
})

test('choice order missing current allotment does not unlock unrestricted upward candidates', () => {
  const r = run({
    current_college_code: 2,
    current_branch_code: 'CS',
    choice_order: [
      { college_code: 5, branch_code: 'CS' },
      { college_code: 1419, branch_code: 'EC' },
    ],
  })
  assertStrict.deepStrictEqual(actions(r), {
    safe: 'stay',
    optimal: 'stay',
    risk: 'stay',
  })
  assertStrict.deepStrictEqual([...pickCodes(r)], [])
  assertStrict.ok(
    r.warnings.some((w) => w.includes('not in your submitted choice order')),
    `expected missing-current warning, got: ${JSON.stringify(r.warnings)}`
  )
})

test('valid choice order with current at position 3 processes normally', () => {
  const r = run({
    current_college_code: 2,
    current_branch_code: 'CS',
    choice_order: [
      { college_code: 5, branch_code: 'CS' },
      { college_code: 1419, branch_code: 'EC' },
      { college_code: 2, branch_code: 'CS' },
    ],
  })
  assertStrict.ok(
    !r.warnings.some((w) => w.includes('not in your submitted choice order')),
    `unexpected missing-current warning: ${JSON.stringify(r.warnings)}`
  )
  const codes = pickCodes(r)
  assertStrict.ok(codes.has('5|CS'), 'choice above current should be reachable')
  assertStrict.ok(codes.has('1419|EC'), 'choice above current should be reachable')
  assertStrict.ok(!codes.has('2|CS'), 'current allotment is not an upward target')
})

// ---------------------------------------------------------------------------
// F3: warning truthfulness — distinguish missing evidence from choice-order
// filtering that removes every candidate.
// ---------------------------------------------------------------------------

test('empty choice order warns empty, not missing evidence', () => {
  const r = run({
    current_college_code: 2,
    current_branch_code: 'CS',
    choice_order: [],
  })
  assertStrict.deepStrictEqual(actions(r), {
    safe: 'stay',
    optimal: 'stay',
    risk: 'stay',
  })
  assertStrict.deepStrictEqual([...pickCodes(r)], [])
  assertStrict.ok(
    r.warnings.some((w) => w.includes('choice order is empty')),
    `expected empty-choice-order warning, got: ${JSON.stringify(r.warnings)}`
  )
  assertStrict.ok(
    !r.warnings.some((w) =>
      w.includes('no college and branch combination had official closing-rank evidence')
    ),
    'should not claim missing evidence when filtering removed rows'
  )
})

test('current at top warns nothing above, not missing evidence', () => {
  const r = run({
    current_college_code: 2,
    current_branch_code: 'CS',
    choice_order: [{ college_code: 2, branch_code: 'CS' }],
  })
  assertStrict.deepStrictEqual(actions(r), {
    safe: 'stay',
    optimal: 'stay',
    risk: 'stay',
  })
  assertStrict.deepStrictEqual([...pickCodes(r)], [])
  assertStrict.ok(
    r.warnings.some((w) => w.includes('ranked first')),
    `expected current-at-top warning, got: ${JSON.stringify(r.warnings)}`
  )
  assertStrict.ok(
    !r.warnings.some((w) =>
      w.includes('no college and branch combination had official closing-rank evidence')
    ),
    'should not claim missing evidence when current is at top'
  )
})

test('missing current still warns not in order', () => {
  const r = run({
    current_college_code: 2,
    current_branch_code: 'CS',
    choice_order: [
      { college_code: 5, branch_code: 'CS' },
      { college_code: 1419, branch_code: 'EC' },
    ],
  })
  assertStrict.deepStrictEqual(actions(r), {
    safe: 'stay',
    optimal: 'stay',
    risk: 'stay',
  })
  assertStrict.deepStrictEqual([...pickCodes(r)], [])
  assertStrict.ok(
    r.warnings.some((w) => w.includes('not in your submitted choice order')),
    `expected missing-current warning, got: ${JSON.stringify(r.warnings)}`
  )
})

test('no choice order with evidence: no empty warning', () => {
  const r = run({
    current_college_code: 2,
    current_branch_code: 'CS',
  })
  assertStrict.ok(
    !r.warnings.some((w) => w.toLowerCase().includes('choice order')),
    `unexpected choice-order warning with no order submitted: ${JSON.stringify(r.warnings)}`
  )
  for (const mode of ['safe', 'optimal', 'risk']) {
    const v = r.modes[mode].verdict
    assertStrict.strictEqual(v.action, 'stay')
    assertStrict.ok(
      v.reasoning.includes('without your submitted choice order'),
      `${mode}: should cite missing choice order`
    )
  }
})

// ---------------------------------------------------------------------------
// F5: empty-order parity — JS echo must preserve [] distinct from null.
// ---------------------------------------------------------------------------

test('empty choice order echo preserves empty list', () => {
  const rEmpty = run({
    current_college_code: 2,
    current_branch_code: 'CS',
    choice_order: [],
  })
  assertStrict.deepStrictEqual(rEmpty.input.choice_order, [])

  const rNone = run({
    current_college_code: 2,
    current_branch_code: 'CS',
  })
  assertStrict.strictEqual(rNone.input.choice_order, null)
})

test('empty choice order echo without current allotment', () => {
  const r = run({
    current_college_code: null,
    current_branch_code: null,
    choice_order: [],
  })
  assertStrict.deepStrictEqual(r.input.choice_order, [])
  for (const mode of ['safe', 'optimal', 'risk']) {
    assertStrict.strictEqual(r.modes[mode].verdict.action, 'no_allotment')
  }
})
