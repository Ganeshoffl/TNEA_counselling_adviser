import { render, screen } from '@testing-library/react'
import ConfirmationOptions from '../src/components/ConfirmationOptions'

test('renders human-readable descriptions, not raw IDs or tokens (F7 allotted)', () => {
  render(<ConfirmationOptions hasAllotment={true} currentRound={2} />)

  // Official labels must appear
  expect(screen.getByText('Accept and Join')).toBeInTheDocument()
  expect(screen.getByText('Accept and Upward')).toBeInTheDocument()
  expect(screen.getByText('Decline and Upward')).toBeInTheDocument()
  expect(screen.getByText('Decline and Move to Next Round')).toBeInTheDocument()
  expect(screen.getByText('Decline and Quit')).toBeInTheDocument()

  // Raw internal IDs must NOT appear
  expect(screen.queryByText('accept_and_join')).not.toBeInTheDocument()
  expect(screen.queryByText('has_allotment')).not.toBeInTheDocument()
  expect(screen.queryByText('any_published_round')).not.toBeInTheDocument()
  expect(screen.queryByText('requires_choice_order')).not.toBeInTheDocument()

  // No stale 'choosing in this round' wording
  expect(screen.queryByText(/choosing in this round/i)).not.toBeInTheDocument()

  // Uncertainty disclosure is present
  expect(screen.getAllByText(/uncertainty/i).length).toBeGreaterThan(0)
  // Round 3 consequences are marked uncertain
  expect(screen.getAllByText(/Round 3/i).length).toBeGreaterThan(0)
})

test('shows only the no-allotment option when no allotment (F7 no-allotment)', () => {
  render(<ConfirmationOptions hasAllotment={false} currentRound={2} />)

  expect(
    screen.getByText('Upward or Move to Next Round (no seat allotted)')
  ).toBeInTheDocument()
  expect(screen.queryByText('Accept and Join')).not.toBeInTheDocument()
  expect(screen.queryByText('Accept and Upward')).not.toBeInTheDocument()
  expect(screen.queryByText('Decline and Upward')).not.toBeInTheDocument()
})

test('round 3 keeps decline options with uncertainty (F7 round 3)', () => {
  render(<ConfirmationOptions hasAllotment={true} currentRound={3} />)

  expect(
    screen.getAllByText('Decline and Upward').length
  ).toBeGreaterThan(0)
  expect(
    screen.getAllByText('Decline and Move to Next Round').length
  ).toBeGreaterThan(0)
  expect(screen.getAllByText(/Round 3/i).length).toBeGreaterThan(0)
})

test('uses options applicable to your situation, not claiming six appear at once', () => {
  const { container } = render(<ConfirmationOptions hasAllotment={false} currentRound={2} />)

  // Only one option renders for no-allotment state
  const optionItems = container.querySelectorAll('.option-item')
  expect(optionItems.length).toBe(1)

  // The intro text doesn't claim all six appear simultaneously
  const hint = container.querySelector('.hint')
  expect(hint.textContent).not.toContain('six official')
})
