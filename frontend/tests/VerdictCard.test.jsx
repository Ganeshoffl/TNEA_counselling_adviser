import { render, screen } from '@testing-library/react'
import VerdictCard from '../src/components/VerdictCard'

const definition = {
  label: 'Safe',
  tnea_mechanism: 'Accept and Upward',
  downside: 'Conditional retention.',
}

test('renders a human-readable label for no_allotment action (F6)', () => {
  const verdict = {
    action: 'no_allotment',
    headline: 'No current allotment - upward or move to next round',
    target: null,
    target_quality: null,
    probability: null,
    expected_value: null,
    tnea_mechanism: 'Upward or move to next round',
    reasoning: 'You do not have a current allotment.',
  }

  render(<VerdictCard mode="safe" verdict={verdict} definition={definition} />)

  // The headline should show "No allotment: ..." not raw "no_allotment: ..."
  const headline = screen.getByText(
    'No allotment: No current allotment - upward or move to next round'
  )
  expect(headline).toBeInTheDocument()

  // No raw internal token should appear
  expect(screen.queryByText('no_allotment')).not.toBeInTheDocument()
})

test('never exposes raw internal action tokens (F6 safety net)', () => {
  const verdict = {
    action: 'compare_not_possible',
    headline: 'Cannot compare against your current seat',
    target: 'Some College - CS',
    target_quality: 50.0,
    current_quality: 45.0,
    probability: 0.5,
    expected_value: { expected_quality: 47.5, fallback_quality: 45.0 },
    tnea_mechanism: 'Stay with current allotment',
    reasoning: 'Cannot compare.',
  }

  render(<VerdictCard mode="safe" verdict={verdict} definition={definition} />)

  // Raw token 'compare_not_possible' should not appear as a visible label
  expect(screen.queryByText('compare_not_possible')).not.toBeInTheDocument()
  // But the human-readable label should
  expect(screen.getByText('Cannot compare: Cannot compare against your current seat')).toBeInTheDocument()
})
