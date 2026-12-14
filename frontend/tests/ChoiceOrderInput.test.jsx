import { render, screen, fireEvent } from '@testing-library/react'
import ChoiceOrderInput from '../src/components/ChoiceOrderInput'

const colleges = [
  {
    college_code: 2,
    display_name: 'Annamalai University',
    official_name: 'Annamalai University Official',
    branches: ['CS', 'EC'],
    data_confidence: 'A',
    recommendable: true,
  },
  {
    college_code: 5,
    display_name: 'Sri Krishna College',
    official_name: 'Sri Krishna College Official',
    branches: ['CS', 'ME'],
    data_confidence: 'S',
    recommendable: true,
  },
]

const branches = {
  CS: 'Computer Science and Engineering',
  EC: 'Electronics and Communication',
  ME: 'Mechanical Engineering',
}

function renderComponent(props = {}) {
  const onChange = vi.fn()
  const utils = render(
    <ChoiceOrderInput
      colleges={colleges}
      branches={branches}
      onChange={onChange}
      {...props}
    />
  )
  return { ...utils, onChange }
}

function collegeButtonRegex(collegeDisplay) {
  return new RegExp(
    '\\[\\d+\\] ' + collegeDisplay.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  )
}

function addPreference(collegeDisplay, branchCode) {
  fireEvent.change(screen.getByLabelText('College'), {
    target: { value: collegeDisplay },
  })
  const collegeButton = screen.getByRole('button', {
    name: collegeButtonRegex(collegeDisplay),
  })
  fireEvent.click(collegeButton)
  fireEvent.change(screen.getByLabelText('Branch'), { target: { value: branchCode } })
  fireEvent.click(screen.getByText('Add to list'))
}

test('emits onChange with the ordered preferences after each add (F1 wiring)', () => {
  const { onChange } = renderComponent()

  addPreference('Annamalai University', 'CS')
  addPreference('Sri Krishna College', 'ME')

  expect(onChange).toHaveBeenCalledTimes(2)
  expect(onChange).toHaveBeenLastCalledWith([
    {
      college_code: 2,
      branch_code: 'CS',
      college_name: 'Annamalai University',
      branch_name: 'Computer Science and Engineering',
    },
    {
      college_code: 5,
      branch_code: 'ME',
      college_name: 'Sri Krishna College',
      branch_name: 'Mechanical Engineering',
    },
  ])
})

test('preserves exact order after add, remove, move up/down and clear', () => {
  const { onChange } = renderComponent()

  addPreference('Annamalai University', 'CS')
  addPreference('Sri Krishna College', 'CS')

  expect(onChange).toHaveBeenLastCalledWith([
    {
      college_code: 2,
      branch_code: 'CS',
      college_name: 'Annamalai University',
      branch_name: 'Computer Science and Engineering',
    },
    {
      college_code: 5,
      branch_code: 'CS',
      college_name: 'Sri Krishna College',
      branch_name: 'Computer Science and Engineering',
    },
  ])

  // Move the second item up
  const moveUpButtons = screen.getAllByTitle('Move up')
  fireEvent.click(moveUpButtons[moveUpButtons.length - 1])

  expect(onChange).toHaveBeenLastCalledWith([
    {
      college_code: 5,
      branch_code: 'CS',
      college_name: 'Sri Krishna College',
      branch_name: 'Computer Science and Engineering',
    },
    {
      college_code: 2,
      branch_code: 'CS',
      college_name: 'Annamalai University',
      branch_name: 'Computer Science and Engineering',
    },
  ])

  // Remove the first item
  const removeButtons = screen.getAllByTitle('Remove')
  fireEvent.click(removeButtons[0])

  expect(onChange).toHaveBeenLastCalledWith([
    {
      college_code: 2,
      branch_code: 'CS',
      college_name: 'Annamalai University',
      branch_name: 'Computer Science and Engineering',
    },
  ])

  // Clear all
  fireEvent.click(screen.getByText('Clear all'))
  expect(onChange).toHaveBeenLastCalledWith([])
})

test('rejects duplicate preferences and does not call onChange', () => {
  const { onChange } = renderComponent()

  addPreference('Annamalai University', 'CS')
  onChange.mockClear()

  // Trying to add the same college+branch again must be a no-op.
  addPreference('Annamalai University', 'CS')

  expect(onChange).not.toHaveBeenCalled()
})

test('renders current allotment label and marker with currentCollegeCode/currentBranchCode', () => {
  const { onChange } = renderComponent({
    currentCollegeCode: 2,
    currentBranchCode: 'CS',
  })

  expect(screen.getByText('Your current allotment:')).toBeInTheDocument()
  expect(screen.getByText('Annamalai University — CS')).toBeInTheDocument()

  // Add the current allotment as a preference -> marker should appear
  addPreference('Annamalai University', 'CS')
  expect(screen.getByText('(current allotment)')).toBeInTheDocument()
})

test('no allotment path does not call onChange until a preference is added', () => {
  const { onChange } = renderComponent({
    currentCollegeCode: null,
    currentBranchCode: null,
  })
  expect(onChange).not.toHaveBeenCalled()

  addPreference('Sri Krishna College', 'ME')
  expect(onChange).toHaveBeenCalledTimes(1)
  expect(onChange).toHaveBeenLastCalledWith([
    {
      college_code: 5,
      branch_code: 'ME',
      college_name: 'Sri Krishna College',
      branch_name: 'Mechanical Engineering',
    },
  ])
})
