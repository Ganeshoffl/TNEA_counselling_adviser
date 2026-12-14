import {
  applicableOptions,
  getOption,
  optionIds,
  STATE_HAS_ALLOTMENT,
  STATE_NO_ALLOTMENT,
} from '../engine/confirmationOptions'

/**
 * Displays the official TNEA seat-confirmation options applicable to the
 * candidate's current state (has allotment / no allotment) and counselling
 * round.
 *
 * These are *informational reference data* about the TNEA counselling procedure
 * — deliberately separate from the Safe / Optimal / Risk / Stay advisory modes
 * rendered in VerdictCard. This component never implies that the app submits
 * choices to TNEA or that it persists any confirmation decision. Official
 * decisions must be completed through the TNEA portal.
 *
 * Props:
 *   hasAllotment  boolean — does the candidate currently hold an allotment?
 *   currentRound  number  — the counselling round being chosen for
 *   compact       boolean — render a denser variant (used beside the verdict)
 */

const SOURCE_NOTE_COLOR = '#a78bfa'

// Human-readable labels for internal constraint tokens, so students never see
// raw IDs or machine-readable state/constraint strings.
const STATE_LABELS = {
  [STATE_HAS_ALLOTMENT]: 'You hold a current allotment.',
  [STATE_NO_ALLOTMENT]: 'You do not hold a current allotment.',
}

const CONSTRAINT_LABELS = {
  any_published_round: 'Available in any published counselling round.',
  requires_choice_order: 'Requires your submitted choice order (preferences ranked above your current allotment are the only upward targets).',
}

export default function ConfirmationOptions({
  hasAllotment = false,
  currentRound = null,
  compact = false,
}) {
  const options = applicableOptions(hasAllotment, currentRound)
  const stateLabel = STATE_LABELS[hasAllotment ? STATE_HAS_ALLOTMENT : STATE_NO_ALLOTMENT]

  return (
    <section
      className="confirmation-options"
      aria-labelledby="confirmation-options-heading"
    >
      <h2 id="confirmation-options-heading" style={{ marginTop: 0 }}>
        Official TNEA confirmation options
      </h2>
      <p className="field">
        <span className="hint">
          These are the official seat-confirmation options published in the TNEA
          counselling procedure. They are reference information, not a
          recommendation from this tool. Your advisory result (Stay / Move up /
          No allotment) is shown separately above.
        </span>
      </p>

      <div className="field">
        <label>Your situation</label>
        <span className="hint">
          {stateLabel}
          {currentRound ? ` Round ${currentRound}.` : ''}
        </span>
      </div>

      {options.length === 0 ? (
        <div className="callout warn">
          No official confirmation options apply to your state and round
          combination.
        </div>
      ) : (
        <ul className="option-list">
          {options.map((opt) => (
            <li key={opt.id} className="option-item">
              <div className="option-head">
                <span className="option-label">{opt.label}</span>
                {compact ? null : (
                  <span className="option-state" title="Applies when you">
                    {opt.applicable_states.map((s) => STATE_LABELS[s] || s).join(' ')}
                  </span>
                )}
              </div>
              <p className="option-consequence">{opt.consequence}</p>
              <dl className="option-meta">
                <dt>Applies when</dt>
                <dd>{opt.applicable_states.map((s) => STATE_LABELS[s] || s).join(' ')}</dd>
                <dt>Round constraints</dt>
                <dd>{opt.round_constraints.map((c) => CONSTRAINT_LABELS[c] || c).join(' ')}</dd>
                <dt>Policy source</dt>
                <dd>
                  <a
                    href={opt.source.url}
                    target="_blank"
                    rel="noreferrer"
                    className="source-link"
                  >
                    {opt.source.label} ({opt.source.year})
                  </a>
                  <span className="source-year" style={{ color: SOURCE_NOTE_COLOR }}>
                    · {opt.source.year} procedure
                  </span>
                </dd>
                {compact ? null : (
                  <>
                    <dt>Uncertainty</dt>
                    <dd className="uncertainty">⚠ {opt.uncertainty}</dd>
                  </>
                )}
              </dl>
            </li>
          ))}
        </ul>
      )}

      <div className="callout" style={{ marginTop: 10 }}>
        <strong>Important:</strong> This app does not submit choices to TNEA, does
        not store your preferences, and cannot confirm a seat on your behalf.
        Complete any official confirmation (Accept and Join, Accept and Upward,
        Decline and Upward, Decline and Move to Next Round, or Decline and Quit)
        through the TNEA counselling portal at tneaonline.org. Figures shown here
        are estimates; official allotment results are published by the
        Directorate of Technical Education.
      </div>
    </section>
  )
}
