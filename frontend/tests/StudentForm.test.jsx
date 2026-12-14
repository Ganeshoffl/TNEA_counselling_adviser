import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import StudentForm from '../src/components/StudentForm'

const meta = {
  admission_year: 2026,
  supported_rounds: [1, 2, 3],
  rounds_with_official_data: [1, 2, 3],
  communities: ['OC', 'BC', 'BCM', 'MBC', 'SC', 'SCA', 'ST'],
}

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
  {
    college_code: 7,
    display_name: 'College of Engineering Guindy',
    official_name: 'College of Engineering Guindy Official',
    branches: ['CS', 'EE'],
    data_confidence: 'B',
    recommendable: true,
  },
]

const branches = {
  CS: 'Computer Science and Engineering',
  EC: 'Electronics and Communication',
  ME: 'Mechanical Engineering',
  EE: 'Electrical and Electronics Engineering',
}

function renderForm(props = {}) {
  const onSubmit = vi.fn()
  const utils = render(
    <StudentForm
      meta={meta}
      branches={branches}
      colleges={colleges}
      loading={false}
      onSubmit={onSubmit}
      {...props}
    />
  )
  return { ...utils, onSubmit }
}

function collegeButtonRegex(collegeDisplay) {
  return new RegExp(
    '\\[\\d+\\] ' + collegeDisplay.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  )
}

function addChoiceOrderPreference(collegeDisplay, branchCode) {
  fireEvent.change(screen.getByLabelText('College'), {
    target: { value: collegeDisplay },
  })
  // ChoiceOrderInput's college-match buttons come after StudentForm's in the DOM;
  // pick the last matching button.
  const collegeButtons = screen.getAllByRole('button', {
    name: collegeButtonRegex(collegeDisplay),
  })
  fireEvent.click(collegeButtons[collegeButtons.length - 1])
  fireEvent.change(screen.getByLabelText('Branch'), { target: { value: branchCode } })
  const addButtons = screen.getAllByText('Add to list')
  fireEvent.click(addButtons[addButtons.length - 1])
}

test('submits choice_order payload with preferences in exact order (F1 end-to-end)', () => {
  const { onSubmit } = renderForm()

  fireEvent.change(screen.getByLabelText('Cutoff mark (out of 200)'), {
    target: { value: '170' },
  })
  fireEvent.change(screen.getByLabelText('TNEA rank'), { target: { value: '60000' } })
  fireEvent.change(screen.getByLabelText('Community'), { target: { value: 'MBC' } })
  fireEvent.change(screen.getByLabelText('Counselling round'), {
    target: { value: '2' },
  })

  // Add two preferences, then reorder so the second choice moves to the top
  addChoiceOrderPreference('Annamalai University', 'CS') // index 0
  addChoiceOrderPreference('Sri Krishna College', 'CS') // index 1

  // Move Sri Krishna College (index 1) up to position 0
  const moveUpButtons = screen.getAllByTitle('Move up')
  fireEvent.click(moveUpButtons[moveUpButtons.length - 1])

  fireEvent.click(screen.getAllByText('Get recommendation')[0])

  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect(onSubmit).toHaveBeenCalledWith({
    cutoff_mark: 170,
    rank: 60000,
    community: 'MBC',
    current_round: 2,
    current_college_code: null,
    current_branch_code: null,
    choice_order: [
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
    ],
    limit: 10,
  })
})

test('sends null choice_order when no preferences are added (fail-safe, no filtering)', () => {
  const { onSubmit } = renderForm()

  fireEvent.change(screen.getByLabelText('Cutoff mark (out of 200)'), {
    target: { value: '170' },
  })
  fireEvent.change(screen.getByLabelText('TNEA rank'), { target: { value: '60000' } })
  fireEvent.change(screen.getByLabelText('Community'), { target: { value: 'MBC' } })
  fireEvent.change(screen.getByLabelText('Counselling round'), {
    target: { value: '2' },
  })

  fireEvent.click(screen.getAllByText('Get recommendation')[0])

  expect(onSubmit).toHaveBeenCalledTimes(1)
  const payload = onSubmit.mock.calls[0][0]
  expect(payload.choice_order).toBeNull()
})

test('does not offer Round 4 even before metadata loads (F8)', () => {
  const { onSubmit } = renderForm({ meta: null })

  // With meta null, the fallback must be [1, 2, 3], not [1, 2, 3, 4]
  const roundOptions = screen.getAllByRole('option', { name: /Round \d/ })
  const roundLabels = roundOptions.map((o) => o.textContent)
  expect(roundLabels).toEqual(['Round 1', 'Round 2', 'Round 3'])
  expect(roundLabels).not.toContain('Round 4')

  fireEvent.change(screen.getByLabelText('Cutoff mark (out of 200)'), {
    target: { value: '170' },
  })
  fireEvent.change(screen.getByLabelText('TNEA rank'), { target: { value: '60000' } })
  fireEvent.change(screen.getByLabelText('Community'), { target: { value: 'MBC' } })
  fireEvent.change(screen.getByLabelText('Counselling round'), {
    target: { value: '3' },
  })

  fireEvent.click(screen.getAllByText('Get recommendation')[0])

  expect(onSubmit).toHaveBeenCalledTimes(1)
  const payload = onSubmit.mock.calls[0][0]
  expect(payload.current_round).toBe(3)
})

test('includes current allotment at first, middle and last positions in payload', () => {
  const positions = [0, 1, 2]
  positions.forEach((position) => {
    const { onSubmit } = renderForm()

    fireEvent.change(screen.getByLabelText('Cutoff mark (out of 200)'), {
      target: { value: '170' },
    })
    fireEvent.change(screen.getByLabelText('TNEA rank'), { target: { value: '60000' } })
    fireEvent.change(screen.getByLabelText('Community'), { target: { value: 'MBC' } })
    fireEvent.change(screen.getByLabelText('Counselling round'), {
      target: { value: '2' },
    })

    // Select current allotment (StudentForm's college-search button is first in DOM)
    fireEvent.change(screen.getByLabelText('Search your allotted college'), {
      target: { value: 'Annamalai' },
    })
    const allotmentButtons = screen.getAllByRole('button', {
      name: /\[2\] Annamalai University/,
    })
    fireEvent.click(allotmentButtons[0])
    fireEvent.change(screen.getByLabelText('Allotted branch'), { target: { value: 'CS' } })

    // Add preferences such that current allotment is at the given position
    const prefs = []
    if (position >= 1) prefs.push({ college: 'College of Engineering Guindy', branch: 'CS' })
    if (position >= 2) prefs.push({ college: 'Sri Krishna College', branch: 'CS' })
    prefs.push({ college: 'Annamalai University', branch: 'CS' }) // current allotment

    prefs.forEach((p) => addChoiceOrderPreference(p.college, p.branch))

    fireEvent.click(screen.getAllByText('Get recommendation')[0])

    expect(onSubmit).toHaveBeenCalledTimes(1)
    const payload = onSubmit.mock.calls[0][0]
    expect(payload.current_college_code).toBe(2)
    expect(payload.current_branch_code).toBe('CS')
    expect(payload.choice_order[position]).toEqual({
      college_code: 2,
      branch_code: 'CS',
      college_name: 'Annamalai University',
      branch_name: 'Computer Science and Engineering',
    })
    cleanup()
  })
})
