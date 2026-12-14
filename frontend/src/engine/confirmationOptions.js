/** Structured data for the six official TNEA seat-confirmation options.
 *
 * Mirror of backend/app/confirmation_options.py. Kept in step with the Python
 * copy so the static (JavaScript) build and the API (Python) present identical
 * policy information.
 *
 * This document is the counselling procedure in force for the 2026 admission
 * cycle. Its body states "TNEA 2026 - Online Counselling Procedure"; the source
 * filename retains "2024" as the base procedure revision, which does NOT reflect
 * the content year. The PDF was read directly and its item-10 confirmation-option
 * clauses are quoted verbatim in the option consequences below. Counselling is
 * conducted online in 3 rounds (item 7); the procedure does not special-case
 * Round 3 and does not state the terminal-round consequence of a declined seat,
 * so that consequence is marked uncertain. The 2026 Information Brochure
 * (https://static.tneaonline.org/docs/2_Information_Brochure_2026.pdf)
 * corroborates the six options.
 *
 * Where a detail could not be confirmed from an official source, it is marked as
 * uncertain and is NOT presented as confirmed 2026 policy.
 */

const SOURCE = {
  url: 'https://static.tneaonline.org/docs/8_TNEA_2024_Counselling_procedure_2026.pdf',
  year: 2026,
  label: 'TNEA counselling procedure (DoTE, Tamil Nadu)',
  note:
    'Official TNEA counselling-procedure document in force for the 2026 ' +
    'admission cycle (static.tneaonline.org). Its body states "TNEA 2026 - Online ' +
    'Counselling Procedure"; the source filename retains \'2024\' as the base ' +
    'procedure revision, which does not reflect the content year. The PDF was read ' +
    'directly and item-10 clauses are quoted verbatim in the option consequences. ' +
    'Counselling is conducted online in 3 rounds (item 7). Round 3 is the last ' +
    'general counselling round; the procedure does not state what happens after a ' +
    'declined seat or a failed upward movement at Round 3, so that terminal-round ' +
    'consequence is uncertain and is not presented as confirmed policy. The 2026 ' +
    'Information Brochure ' +
    '(https://static.tneaonline.org/docs/2_Information_Brochure_2026.pdf) ' +
    'corroborates the six options.',
};

const STATE_HAS_ALLOTMENT = 'has_allotment';
const STATE_NO_ALLOTMENT = 'no_allotment';

const CONFIRMATION_OPTIONS = [
  {
    id: 'accept_and_join',
    label: 'Accept and Join',
    applicable_states: [STATE_HAS_ALLOTMENT],
    round_constraints: ['any_published_round'],
    consequence:
      'You accept the allotted seat and confirm you will join the college. ' +
      'You must download the provisional allotment order and report to the ' +
      'college on or before the date specified in the allotment order for ' +
      'admission, including payment of fees. Non-reporting and non-payment of ' +
      'fees will be considered as not willing to join: the allotment order ' +
      'will be cancelled, you will lose the allotted seat, and you will not ' +
      'be considered for further rounds of counselling. ' +
      '(Procedure item 10, option i.)',
    source: SOURCE,
    uncertainty:
      'Read directly from the official TNEA 2026 counselling procedure PDF ' +
      '(item 10, option i). The procedure names no specific deadline date or ' +
      'fee amount; those are stated in the candidate\'s own allotment order.',
  },
  {
    id: 'accept_and_upward',
    label: 'Accept and Upward',
    applicable_states: [STATE_HAS_ALLOTMENT],
    round_constraints: ['any_published_round', 'requires_choice_order'],
    consequence:
      'You accept the allotted seat but wait for a higher choice. You are ' +
      'given a tentative allotment order and must report to the nearest TFC ' +
      'on or before the date specified in the allotment order and pay the ' +
      'necessary fees for upward movement and confirmation of the previous ' +
      'allotment. The previously allotted choice is retained only if you ' +
      'report and pay the necessary fee (\'as he/she has paid the necessary ' +
      'fee in the TFC\'). Non-reporting and non-payment of fees will be ' +
      'considered as not willing to join: the allotment order will be ' +
      'cancelled, you will lose the allotted seat, and you will not be ' +
      'considered for further rounds of counselling. Only choices ranked ' +
      'above your current allotment in your choice order can be reached ' +
      'through upward movement. ' +
      '(Procedure item 10, option ii.)',
    source: SOURCE,
    uncertainty:
      'Read directly from the official TNEA 2026 counselling procedure PDF ' +
      '(item 10, option ii). The procedure names no specific deadline date or ' +
      'fee amount; those are stated in the candidate\'s own allotment order. ' +
      'Retention of the previous allotment is conditional on fee payment and ' +
      'reporting, not automatic.',
  },
  {
    id: 'decline_and_upward',
    label: 'Decline and Upward',
    applicable_states: [STATE_HAS_ALLOTMENT],
    round_constraints: ['any_published_round', 'requires_choice_order'],
    consequence:
      'You decline your allotted seat and wait for a higher choice. If you ' +
      'are unable to get your preferred allotment in upward movement, the ' +
      'official procedure moves you to the next round without the declined ' +
      'seat. Counselling is conducted online in 3 rounds (item 7), so there ' +
      'is no general next round after Round 3; the procedure does not state ' +
      'what happens after a declined seat at Round 3, and that ' +
      'terminal-round consequence is uncertain and not presented as confirmed ' +
      'policy. The downside is real: you may end up with a weaker college or ' +
      'none. ' +
      '(Procedure item 10, option iii.)',
    source: SOURCE,
    uncertainty:
      'Read directly from the official TNEA 2026 counselling procedure PDF ' +
      '(item 10, option iii). The procedure describes 3 rounds and does not ' +
      'special-case Round 3 or state the consequence of declining at Round 3; ' +
      'whether decline feeds into supplementary counselling is unresolved.',
  },
  {
    id: 'decline_and_move_next',
    label: 'Decline and Move to Next Round',
    applicable_states: [STATE_HAS_ALLOTMENT],
    round_constraints: ['any_published_round'],
    consequence:
      'You decline your allotted seat outright because you do not wish to ' +
      'wait for upward movement, but you are willing to participate in the ' +
      'next counselling round. Counselling is conducted online in 3 rounds ' +
      '(item 7), so there is no general next round after Round 3; the ' +
      'procedure does not state what happens after a declined seat at Round ' +
      '3, and that terminal-round consequence is uncertain and not presented ' +
      'as confirmed policy. You give up the current seat and compete again ' +
      'only if a next round is published. ' +
      '(Procedure item 10, option iv.)',
    source: SOURCE,
    uncertainty:
      'Read directly from the official TNEA 2026 counselling procedure PDF ' +
      '(item 10, option iv). The procedure describes 3 rounds and does not ' +
      'special-case Round 3 or state the consequence of declining at Round 3; ' +
      'this terminal-round consequence is unresolved and not confirmed by the ' +
      'published procedure.',
  },
  {
    id: 'decline_and_quit',
    label: 'Decline and Quit',
    applicable_states: [STATE_HAS_ALLOTMENT],
    round_constraints: ['any_published_round'],
    consequence:
      'You give up the allotted seat entirely and exit the counselling process. ' +
      'No seat is retained and no further allotment is pursued through TNEA. ' +
      'You do not wish to participate in subsequent rounds. ' +
      '(Procedure item 10, option v.)',
    source: SOURCE,
    uncertainty:
      'Read directly from the official TNEA 2026 counselling procedure PDF ' +
      '(item 10, option v). The procedure does not state whether a candidate ' +
      'who quits can re-register if a later window opens; that rule is ' +
      'unresolved and not presented as confirmed policy.',
  },
  {
    id: 'no_allotment_choose_or_next',
    label: 'Upward or Move to Next Round (no seat allotted)',
    applicable_states: [STATE_NO_ALLOTMENT],
    round_constraints: ['any_published_round'],
    consequence:
      'You do not hold a current allotment, so there is no seat to retain ' +
      'or decline. The official no-seat option is \'Upward or move to next ' +
      'round\': you can opt for upward movement. If a seat becomes available ' +
      'during upward movement, it will be allotted to you. If no seats are ' +
      'available during upward movement, then you will be moved to the next ' +
      'round. Counselling is conducted online in 3 rounds (item 7); Round 3 ' +
      'is the last general counselling round, so the procedure does not ' +
      'promise a Round 4 and does not state what happens after upward ' +
      'movement fails at Round 3. That terminal-round consequence is ' +
      'uncertain and not presented as confirmed policy. ' +
      'Accept-and-Upward and Decline-and-Upward do not apply because there ' +
      'is no allotment to accept or decline. ' +
      '(Procedure item 10, option vi.)',
    source: SOURCE,
    uncertainty:
      'Read directly from the official TNEA 2026 counselling procedure PDF ' +
      '(item 10, option vi). The procedure states candidates are moved to the ' +
      'next round after a failed upward movement, but describes only 3 ' +
      'rounds; the consequence after Round 3 is unresolved and is not ' +
      'presented as confirmed policy.',
  },
];

function getOption(optionId) {
  for (const opt of CONFIRMATION_OPTIONS) {
    if (opt.id === optionId) {
      return opt;
    }
  }
  return null;
}

function optionIds() {
  return CONFIRMATION_OPTIONS.map((opt) => opt.id);
}

function applicableOptions(hasAllotment, currentRound) {
  const state = hasAllotment ? STATE_HAS_ALLOTMENT : STATE_NO_ALLOTMENT;
  const applicable = [];
  for (const opt of CONFIRMATION_OPTIONS) {
    if (!opt.applicable_states.includes(state)) {
      continue;
    }
    applicable.push(opt);
  }
  return applicable;
}

function requiresChoiceOrder(optionId) {
  const opt = getOption(optionId);
  return Boolean(opt && opt.round_constraints.includes('requires_choice_order'));
}

function validateOptionFields(options) {
  const opts = options || CONFIRMATION_OPTIONS;
  const required = [
    'id',
    'label',
    'applicable_states',
    'round_constraints',
    'consequence',
    'source',
    'uncertainty',
  ];
  const problems = [];
  const seenIds = new Set();
  for (const opt of opts) {
    for (const field of required) {
      if (!opt[field]) {
        problems.push(
          `option ${opt.id || '<unknown>'}: missing ${field}`
        );
      }
    }
    const oid = opt.id;
    if (seenIds.has(oid)) {
      problems.push(`duplicate option id: ${oid}`);
    }
    seenIds.add(oid);
    const src = opt.source || {};
    for (const sfield of ['url', 'year', 'label', 'note']) {
      if (!(sfield in src)) {
        problems.push(`option ${oid}: source missing ${sfield}`);
      }
    }
  }
  return problems;
}

export {
  CONFIRMATION_OPTIONS,
  SOURCE,
  STATE_HAS_ALLOTMENT,
  STATE_NO_ALLOTMENT,
  getOption,
  optionIds,
  applicableOptions,
  requiresChoiceOrder,
  validateOptionFields,
};
