/** Contract tests for the six official TNEA seat-confirmation options (JavaScript mirror).
 *
 * Mirrors tests/test_confirmation_options.py so the static (JavaScript) build
 * presents identical policy information to the API (Python).
 *
 * Run with:  node --test tests/test_confirmation_options.mjs
 */

import { test } from 'node:test'
import assertStrict from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  CONFIRMATION_OPTIONS,
  STATE_HAS_ALLOTMENT,
  STATE_NO_ALLOTMENT,
  applicableOptions,
  getOption,
  optionIds,
  requiresChoiceOrder,
  validateOptionFields,
} from '../frontend/src/engine/confirmationOptions.js'
import { NO_ALLOTMENT_MECHANISM } from '../frontend/src/engine/engine.js'

const EXPECTED_IDS = [
  'accept_and_join',
  'accept_and_upward',
  'decline_and_upward',
  'decline_and_move_next',
  'decline_and_quit',
  'no_allotment_choose_or_next',
]

test('six options have required fields', () => {
  const problems = validateOptionFields(CONFIRMATION_OPTIONS)
  assertStrict.deepStrictEqual(problems, [], `missing/invalid fields: ${problems}`)
})

test('exactly six options with stable ids', () => {
  const ids = optionIds()
  assertStrict.deepStrictEqual(ids, EXPECTED_IDS)
  assertStrict.strictEqual(CONFIRMATION_OPTIONS.length, 6)
})

test('getOption returns correct shape', () => {
  const opt = getOption('accept_and_upward')
  assertStrict.ok(opt)
  assertStrict.strictEqual(opt.id, 'accept_and_upward')
  assertStrict.strictEqual(opt.label, 'Accept and Upward')
  assertStrict.strictEqual(getOption('does_not_exist'), null)
})

test('allotment eligibility excludes no-allotment option', () => {
  const opts = applicableOptions(true, 2)
  const ids = new Set(opts.map((o) => o.id))
  assertStrict.ok(
    opts.some((o) => o.applicable_states.includes(STATE_HAS_ALLOTMENT))
  )
  assertStrict.ok(!ids.has('no_allotment_choose_or_next'))
  assertStrict.ok(
    ids.has('accept_and_join') &&
      ids.has('accept_and_upward') &&
      ids.has('decline_and_upward')
  )
})

test('no-allotment eligibility returns only no-allotment option', () => {
  const opts = applicableOptions(false, 2)
  const ids = new Set(opts.map((o) => o.id))
  assertStrict.deepStrictEqual(ids, new Set(['no_allotment_choose_or_next']))
  assertStrict.strictEqual(opts.length, 1)
})

test('r1 includes all applicable options', () => {
  const opts = applicableOptions(true, 1)
  const ids = new Set(opts.map((o) => o.id))
  assertStrict.ok(ids.has('decline_and_move_next'))
  assertStrict.ok(ids.has('decline_and_upward'))
  assertStrict.ok(ids.has('accept_and_upward'))
})

test('r2 includes all applicable options', () => {
  const opts = applicableOptions(true, 2)
  const ids = new Set(opts.map((o) => o.id))
  assertStrict.ok(ids.has('decline_and_move_next'))
  assertStrict.ok(ids.has('decline_and_upward'))
})

test('r3 keeps decline options; no auto ban without official evidence', () => {
  // The official procedure describes 3 rounds and does NOT exclude any decline
  // option at Round 3, so the options module must not auto-ban them solely
  // because the round is terminal. Their terminal-round consequence is marked
  // uncertain on each option instead.
  const opts = applicableOptions(true, 3)
  const ids = new Set(opts.map((o) => o.id))
  assertStrict.ok(ids.has('decline_and_upward'))
  assertStrict.ok(ids.has('decline_and_move_next'))
  assertStrict.ok(ids.has('accept_and_join'))
  assertStrict.ok(ids.has('accept_and_upward'))
  assertStrict.ok(ids.has('decline_and_quit'))
})

test('r3 no-allotment option still available', () => {
  const opts = applicableOptions(false, 3)
  const ids = new Set(opts.map((o) => o.id))
  assertStrict.deepStrictEqual(ids, new Set(['no_allotment_choose_or_next']))
})

test('no-allotment mechanism is official upward or next round', () => {
  // The invented "Choose in this round" mechanism is replaced by the official
  // no-seat option "Upward or move to next round".
  assertStrict.strictEqual(NO_ALLOTMENT_MECHANISM, 'Upward or move to next round')
  const opt = getOption('no_allotment_choose_or_next')
  assertStrict.ok(opt.label.includes('Upward or Move to Next Round'))
  assertStrict.ok(!opt.consequence.includes('Choose a college in this round'))
})

test('no-allotment consequence distinguishes allotment from next round', () => {
  const c = getOption('no_allotment_choose_or_next').consequence
  // Official clause vi: a seat available during upward movement is allotted;
  // otherwise the candidate moves to the next round.
  assertStrict.ok(
    c.includes('seat becomes available during upward movement')
  )
  assertStrict.ok(c.includes('moved to the next round'))
  // Round 3 is the last general round: no Round 4 is promised.
  assertStrict.ok(c.includes('Round 3 is the last general counselling round'))
  assertStrict.ok(c.includes('does not promise a Round 4'))
  // The terminal-round consequence is explicitly uncertain, not asserted.
  assertStrict.ok(
    c.includes('does not state what happens after upward movement fails at Round 3')
  )
})

test('accept_and_join requires reporting and payment', () => {
  const c = getOption('accept_and_join').consequence
  assertStrict.ok(c.includes('report to the college'))
  assertStrict.ok(c.includes('payment of fees'))
  assertStrict.ok(c.includes('allotment order will be cancelled'))
  assertStrict.ok(
    c.includes('will not be considered for further rounds of counselling')
  )
  // No invented deadline or amount.
  assertStrict.ok(
    c.includes('on or before the date specified in the allotment order')
  )
})

test('accept_and_upward floor is conditional', () => {
  const c = getOption('accept_and_upward').consequence
  // Floor is conditional on reporting and fee payment, not automatic.
  assertStrict.ok(
    c.includes('retained only if you') || c.includes('only if')
  )
  assertStrict.ok(c.includes('report to the nearest TFC'))
  assertStrict.ok(c.includes('pay the necessary fees'))
  assertStrict.ok(c.includes('allotment order will be cancelled'))
  assertStrict.ok(
    c.includes('will not be considered for further rounds of counselling')
  )
  assertStrict.ok(c.includes('choices ranked') && c.includes('above your current allotment'))
})

test('accept_and_upward mentions item 11 exemption', () => {
  const c = getOption('accept_and_upward').consequence
  // Procedure item 11 fee exemptions must be stated alongside the fee rule.
  assertStrict.ok(c.includes('item 11'))
  assertStrict.ok(c.includes('need not pay necessary fees'))
})

test('retention statement is exemption aware', () => {
  const opt = getOption('accept_and_upward')
  const c = opt.consequence
  const u = opt.uncertainty
  // Retention must not imply unconditional payment: the exemption coexists with
  // the retention condition.
  assertStrict.ok(c.includes('retained only if you'))
  assertStrict.ok(c.includes('need not pay necessary fees'))
  // Uncertainty field must be exemption-aware.
  assertStrict.ok(u.includes('item 11'))
  assertStrict.ok(u.includes('need not pay'))
})

const CANONICAL_SOURCE_NOTE = 'Official TNEA counselling-procedure document in force for the 2026 admission cycle (static.tneaonline.org). Its body states \'TNEA 2026 - Online Counselling Procedure\'; the source filename retains \'2024\' as the base procedure revision, which does not reflect the content year. The PDF was read directly and item-10 confirmation-option clauses are quoted verbatim in the option consequences. Counselling is conducted online in 3 rounds (item 7). Round 3 is the last general counselling round; the procedure does not state what happens after a declined seat or a failed upward movement at Round 3, so that terminal-round consequence is uncertain and is not presented as confirmed policy. The 2026 Information Brochure (https://static.tneaonline.org/docs/2_Information_Brochure_2026.pdf) corroborates the six options.'

test('confirmation options source notes match canonical', () => {
  for (const opt of CONFIRMATION_OPTIONS) {
    assertStrict.strictEqual(opt.source.note, CANONICAL_SOURCE_NOTE, `${opt.id}: source note not canonical`)
  }
})

test('accept_and_upward requires choice order', () => {
  const opt = getOption('accept_and_upward')
  assertStrict.ok(
    opt.round_constraints.includes('requires_choice_order')
  )
  assertStrict.strictEqual(requiresChoiceOrder('accept_and_upward'), true)
  assertStrict.strictEqual(requiresChoiceOrder('accept_and_join'), false)
})

test('every option cites a policy source', () => {
  for (const opt of CONFIRMATION_OPTIONS) {
    const src = opt.source
    assertStrict.ok(src.url, `${opt.id}: source url missing`)
    assertStrict.ok(src.year, `${opt.id}: source year missing`)
    assertStrict.ok(src.label, `${opt.id}: source label missing`)
    assertStrict.ok(src.note, `${opt.id}: source note missing`)
  }
})

test('every option marks uncertainty', () => {
  for (const opt of CONFIRMATION_OPTIONS) {
    assertStrict.ok(opt.uncertainty, `${opt.id}: uncertainty missing`)
    assertStrict.ok(
      opt.uncertainty.length > 10,
      `${opt.id}: uncertainty should state what remains unresolved`
    )
  }
})

test('no duplicate option ids', () => {
  const ids = CONFIRMATION_OPTIONS.map((o) => o.id)
  assertStrict.strictEqual(ids.length, new Set(ids).size)
})

test('options are separate from advisory modes', () => {
  const advisory = new Set(['safe', 'optimal', 'risk', 'stay'])
  for (const opt of CONFIRMATION_OPTIONS) {
    assertStrict.ok(!advisory.has(opt.id))
    assertStrict.ok(!advisory.has(opt.label.toLowerCase()))
  }
})

test('all options cite the verified 2026 procedure', () => {
  const expectedUrl =
    'https://static.tneaonline.org/docs/8_TNEA_2024_Counselling_procedure_2026.pdf'
  for (const opt of CONFIRMATION_OPTIONS) {
    assertStrict.strictEqual(opt.source.url, expectedUrl, `${opt.id}: procedure URL`)
    assertStrict.strictEqual(opt.source.year, 2026, `${opt.id}: source year`)
    assertStrict.ok(opt.source.label, `${opt.id}: source label missing`)
  }
})

test('no-allotment option only for no-allotment state', () => {
  let opts = applicableOptions(true, 2)
  let ids = new Set(opts.map((o) => o.id))
  assertStrict.ok(!ids.has('no_allotment_choose_or_next'))
  opts = applicableOptions(false, 2)
  ids = new Set(opts.map((o) => o.id))
  assertStrict.deepStrictEqual(ids, new Set(['no_allotment_choose_or_next']))
})

test('round 3 uncertainty is visible', () => {
  const opts = applicableOptions(true, 3)
  const ids = new Set(opts.map((o) => o.id))
  assertStrict.ok(ids.has('decline_and_upward'))
  assertStrict.ok(ids.has('decline_and_move_next'))
  for (const opt of opts) {
    if (opt.id === 'decline_and_upward' || opt.id === 'decline_and_move_next') {
      const u = opt.uncertainty
      assertStrict.ok(u.includes('Round 3'), `${opt.id}: Round 3 must be mentioned`)
      assertStrict.ok(
        u.includes('unresolved') || u.includes('not stated') || u.includes('not confirmed'),
        `${opt.id}: Round 3 uncertainty must be visible`
      )
    }
  }
})

// ---------------------------------------------------------------------------
// VerdictCard: the mechanism label must never be presented as an official TNEA
// route. Safe/Optimal/Risk/Stay are advisory; only the six confirmation options
// are official.
// ---------------------------------------------------------------------------

test('VerdictCard does not label the engine mechanism an official TNEA route', () => {
  const src = readFileSync(
    new URL('../frontend/src/components/VerdictCard.jsx', import.meta.url),
    'utf8'
  )
  assertStrict.ok(
    !src.includes('Official TNEA route'),
    'VerdictCard must not say "Official TNEA route" for an advisory mechanism'
  )
  assertStrict.ok(
    src.includes('Advisory route'),
    'VerdictCard should label the mechanism as advisory'
  )
})
